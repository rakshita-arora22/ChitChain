// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {ReentrancyGuardUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";

import {IChitGroup} from "./interfaces/IChitGroup.sol";
import {IChitFactory} from "./interfaces/IChitFactory.sol";
import {ChitConfigLib} from "./libraries/ChitConfigLib.sol";

/// @title ChitGroup
/// @notice One chit fund. Deployed as an EIP-1167 clone by ChitFactory and
///         initialized once. N members each contribute C per round for N
///         rounds; each round's pot (N x C) goes to the member who bids the
///         highest discount in a sealed-bid (commit-reveal) auction. The
///         discount, less the organizer's commission, is shared equally among
///         all members as credit against their next contribution.
/// @dev    Trust model: there is no admin, no pause, no upgrade path and no
///         owner withdrawal. The organizer can only manage the allowlist,
///         start or cancel while Open, and claim their own commission and
///         unused bond. Every token outflow goes through `withdraw()`
///         (pull payments); no loop ever transfers tokens.
contract ChitGroup is IChitGroup, Initializable, ReentrancyGuardUpgradeable {
    using SafeERC20 for IERC20;

    uint256 private constant BPS = 10_000;

    struct Member {
        bool isMember;
        bool defaulted;
        bool hasWon;
        bool finalClaimed;
        uint8 joinOrder; // 1-based position in `_members`
        uint8 wonRound;
        uint256 collateral;
        uint256 retainedSecurity;
        uint256 credit;
        uint256 debt;
    }

    struct Commit {
        bytes32 commitment;
        uint64 seq;
        bool revealed;
        uint256 discount;
    }

    /// @dev Per-default recovery amounts, grouped to keep the stack shallow.
    struct Recovery {
        uint256 dues;
        uint256 penalty;
        uint256 fromCollateral;
        uint256 fromRetained;
        uint256 fromBond;
    }

    // ── immutable after initialize ──────────────────────────────────────
    GroupConfig private _config;
    address public factory;
    address public organizer;

    // ── lifecycle ───────────────────────────────────────────────────────
    Status public status;
    uint256 public currentRound;
    mapping(uint256 round => uint256 timestamp) public roundStart;

    // ── membership ──────────────────────────────────────────────────────
    address[] private _members;
    mapping(address => Member) private _member;
    mapping(address => bool) public isInvited;

    // ── per-round state ─────────────────────────────────────────────────
    mapping(uint256 round => mapping(address => bool)) private _paid;
    mapping(uint256 round => mapping(address => Commit)) private _commits;
    mapping(uint256 round => RoundInfo) private _rounds;
    uint64 private _commitSeq;

    // ── balances and pools (all liabilities of this contract) ───────────
    mapping(address => uint256) public withdrawable;
    /// @notice Sum of every `withdrawable` balance (includes members who left).
    uint256 public totalWithdrawable;
    /// @notice Unused part of the organizer's bond.
    uint256 public bondRemaining;
    /// @notice Dues collected for the current round (cash + credit used + recovered).
    uint256 public roundFunds;
    /// @notice Penalties collected in the current round; shared as dividend at settlement.
    uint256 public penaltiesPool;
    /// @notice Indivisible remainder of the last dividend pool, carried forward.
    uint256 public carriedDust;
    /// @notice Debt repaid by defaulters; shared among non-defaulted members at cycle end.
    uint256 public recoveryPool;
    /// @notice Each eligible member's share of `recoveryPool`, fixed at completion.
    uint256 public recoveryShare;
    /// @dev True if every member defaulted, so the recovery pool is shared among all.
    bool private _recoveryForAll;
    bool private _organizerClaimed;

    // ─────────────────────────────────────────────────────────────────────
    // Modifiers
    // ─────────────────────────────────────────────────────────────────────

    modifier onlyOrganizer() {
        if (msg.sender != organizer) revert NotOrganizer();
        _;
    }

    modifier onlyPhase(Phase expected) {
        Phase actual = _phase();
        if (actual != expected) revert WrongPhase(expected, actual);
        _;
    }

    // ─────────────────────────────────────────────────────────────────────
    // Initialization
    // ─────────────────────────────────────────────────────────────────────

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @inheritdoc IChitGroup
    /// @dev Called by the factory in the same transaction that creates the
    ///      clone. The factory then transfers `organizerBond` in.
    function initialize(GroupConfig calldata cfg, address organizer_, address[] calldata invitees)
        external
        initializer
    {
        ChitConfigLib.validate(cfg);
        if (organizer_ == address(0)) revert InvalidOrganizer();
        if (!cfg.inviteOnly && invitees.length != 0) revert InviteesNotAllowed();

        __ReentrancyGuard_init();

        _config = cfg;
        factory = msg.sender;
        organizer = organizer_;
        status = Status.Open;
        bondRemaining = cfg.organizerBond;

        _addInvitees(invitees);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Open phase: recruiting
    // ─────────────────────────────────────────────────────────────────────

    /// @inheritdoc IChitGroup
    function addInvitees(address[] calldata accounts) external onlyOrganizer onlyPhase(Phase.Open) {
        if (!_config.inviteOnly) revert InviteesNotAllowed();
        _addInvitees(accounts);
    }

    /// @inheritdoc IChitGroup
    /// @dev Removing an address that has already joined does not remove the member.
    function removeInvitees(address[] calldata accounts) external onlyOrganizer onlyPhase(Phase.Open) {
        if (!_config.inviteOnly) revert InviteesNotAllowed();
        if (accounts.length > ChitConfigLib.MAX_INVITEES_PER_CALL) revert TooManyInvitees();
        for (uint256 i; i < accounts.length; ++i) {
            if (isInvited[accounts[i]]) {
                isInvited[accounts[i]] = false;
                emit InviteeRemoved(accounts[i]);
            }
        }
    }

    /// @inheritdoc IChitGroup
    /// @dev Caller must first approve this group for `collateralAmount`.
    function join() external nonReentrant onlyPhase(Phase.Open) {
        address account = msg.sender;
        if (account == organizer) revert OrganizerCannotJoin();
        if (_member[account].isMember) revert AlreadyMember();
        if (_members.length >= _config.memberCount) revert GroupFull();
        if (_config.inviteOnly && !isInvited[account]) revert NotInvited();

        uint256 amount = _config.collateralAmount;
        _members.push(account);
        uint8 order = uint8(_members.length);
        Member storage m = _member[account];
        m.isMember = true;
        m.joinOrder = order;
        m.collateral = amount;

        emit MemberJoined(account, order, amount);

        _config.token.safeTransferFrom(account, address(this), amount);
        IChitFactory(factory).onMemberJoined(account);
    }

    /// @inheritdoc IChitGroup
    /// @dev Collateral is credited to `withdrawable`; later members move up one place.
    function leave() external nonReentrant onlyPhase(Phase.Open) {
        address account = msg.sender;
        Member storage m = _member[account];
        if (!m.isMember) revert NotMember();

        uint256 refund = m.collateral;
        uint256 idx = uint256(m.joinOrder) - 1;
        uint256 len = _members.length;
        for (uint256 i = idx; i + 1 < len; ++i) {
            address next = _members[i + 1];
            _members[i] = next;
            _member[next].joinOrder = uint8(i + 1);
        }
        _members.pop();
        delete _member[account];

        _credit(account, refund, PayoutReason.CollateralRefund);
        emit MemberLeft(account, refund);

        IChitFactory(factory).onMemberLeft(account);
    }

    /// @inheritdoc IChitGroup
    /// @dev Refunds every member's collateral and the organizer's bond.
    function cancel() external onlyOrganizer onlyPhase(Phase.Open) {
        status = Status.Cancelled;
        uint256 len = _members.length;
        for (uint256 i; i < len; ++i) {
            address account = _members[i];
            Member storage m = _member[account];
            uint256 refund = m.collateral;
            m.collateral = 0;
            _credit(account, refund, PayoutReason.CollateralRefund);
        }
        uint256 bond = bondRemaining;
        bondRemaining = 0;
        _credit(organizer, bond, PayoutReason.BondRefund);
        emit GroupCancelled();
    }

    /// @inheritdoc IChitGroup
    /// @dev Explicit start (not auto-start) so members can see the final
    ///      roster before round 1's clock begins.
    function start() external onlyOrganizer onlyPhase(Phase.Open) {
        if (_members.length != _config.memberCount) revert GroupNotFull();
        status = Status.Active;
        currentRound = 1;
        roundStart[1] = block.timestamp;
        emit GroupStarted(block.timestamp);
        emit RoundStarted(1, block.timestamp);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Active: contributions
    // ─────────────────────────────────────────────────────────────────────

    /// @inheritdoc IChitGroup
    /// @dev The contract computes the amount: C minus available credit, plus
    ///      `latePenalty` during grace. Caller approves this group first.
    function contribute() external nonReentrant {
        Phase p = _phase();
        if (p != Phase.Contribution && p != Phase.Grace) revert WrongPhase(Phase.Contribution, p);

        address account = msg.sender;
        Member storage m = _member[account];
        if (!m.isMember) revert NotMember();
        uint256 r = currentRound;
        if (_paid[r][account]) revert AlreadyPaid();

        uint256 c = _config.contributionAmount;
        uint256 creditUsed = _min(m.credit, c);
        bool late = p == Phase.Grace;
        uint256 penalty = late ? _config.latePenalty : 0;
        uint256 amount = c - creditUsed + penalty;

        m.credit -= creditUsed;
        _paid[r][account] = true;
        roundFunds += c; // cash (c - creditUsed) + credit moved in (creditUsed)
        penaltiesPool += penalty;

        emit ContributionPaid(account, r, amount, creditUsed, late);

        if (amount != 0) _config.token.safeTransferFrom(account, address(this), amount);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Active: sealed-bid auction
    // ─────────────────────────────────────────────────────────────────────

    /// @inheritdoc IChitGroup
    /// @dev commitment = keccak256(abi.encode(discount, salt, bidder, group, chainid, round)).
    ///      Re-committing during the commit phase replaces the old commitment
    ///      and takes a new (later) sequence number.
    function commitBid(bytes32 commitment) external onlyPhase(Phase.Commit) {
        address account = msg.sender;
        Member storage m = _member[account];
        if (!m.isMember) revert NotMember();
        if (m.hasWon) revert AlreadyWon();
        uint256 r = currentRound;
        if (m.defaulted || !_paid[r][account]) revert NotEligible();
        if (commitment == bytes32(0)) revert InvalidCommitment();

        uint64 seq = ++_commitSeq;
        _commits[r][account] = Commit({commitment: commitment, seq: seq, revealed: false, discount: 0});
        emit BidCommitted(account, r, seq);
    }

    /// @inheritdoc IChitGroup
    function revealBid(uint256 discount, bytes32 salt) external onlyPhase(Phase.Reveal) {
        address account = msg.sender;
        uint256 r = currentRound;
        Commit storage c = _commits[r][account];
        if (c.commitment == bytes32(0)) revert NoCommitment();
        if (c.revealed) revert AlreadyRevealed();
        if (keccak256(abi.encode(discount, salt, account, address(this), block.chainid, r)) != c.commitment) {
            revert CommitmentMismatch();
        }
        if (discount > maxDiscount()) revert DiscountTooHigh();

        c.revealed = true;
        c.discount = discount;
        emit BidRevealed(account, r, discount);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Settlement (permissionless)
    // ─────────────────────────────────────────────────────────────────────

    /// @inheritdoc IChitGroup
    /// @dev Order: defaults -> no-reveal penalties -> winner -> money -> next round.
    function settleRound() external onlyPhase(Phase.AwaitingSettlement) {
        uint256 r = currentRound;
        bool isFinal = r == _config.memberCount;

        _processDefaults(r);

        address winner;
        uint256 discount;
        if (isFinal) {
            winner = _firstNonWinner();
        } else {
            _processNoReveals(r);
            (winner, discount) = _selectWinner(r);
        }

        _distribute(r, winner, discount, isFinal);

        if (isFinal) {
            _finalize();
            status = Status.Completed;
            emit GroupCompleted();
        } else {
            uint256 next = r + 1;
            currentRound = next;
            roundStart[next] = block.timestamp;
            emit RoundStarted(next, block.timestamp);
        }
    }

    /// @dev Every member who hasn't paid this round defaults (permanently).
    ///      Their dues (C - credit used) and the late penalty are recovered via
    ///      the waterfall: collateral -> retained security -> organizer bond
    ///      (dues only) -> debt.
    function _processDefaults(uint256 r) private {
        uint256 len = _members.length;
        uint256 c = _config.contributionAmount;
        for (uint256 i; i < len; ++i) {
            address account = _members[i];
            if (_paid[r][account]) continue;
            Member storage m = _member[account];

            if (!m.defaulted) {
                m.defaulted = true;
                emit MemberDefaulted(account, r);
            }

            uint256 creditUsed = _min(m.credit, c);
            m.credit -= creditUsed;
            roundFunds += creditUsed;

            Recovery memory rec;
            rec.dues = c - creditUsed;
            rec.penalty = _config.latePenalty;

            // Layer 1: own collateral (dues first, then penalty)
            uint256 a = _min(m.collateral, rec.dues);
            uint256 b = _min(m.collateral - a, rec.penalty);
            m.collateral -= a + b;
            rec.dues -= a;
            rec.penalty -= b;
            rec.fromCollateral = a + b;
            roundFunds += a;
            penaltiesPool += b;

            // Layer 2: retained winner security
            a = _min(m.retainedSecurity, rec.dues);
            b = _min(m.retainedSecurity - a, rec.penalty);
            m.retainedSecurity -= a + b;
            rec.dues -= a;
            rec.penalty -= b;
            rec.fromRetained = a + b;
            roundFunds += a;
            penaltiesPool += b;

            // Layer 3: organizer bond (dues only)
            a = _min(bondRemaining, rec.dues);
            bondRemaining -= a;
            rec.dues -= a;
            rec.fromBond = a;
            roundFunds += a;

            // Layer 4: whatever is left becomes debt; uncovered dues are the
            // round's shortfall (pot - roundFunds), applied in _distribute.
            uint256 remainder = rec.dues + rec.penalty;
            m.debt += remainder;

            emit CollateralSeized(account, r, rec.fromCollateral, rec.fromRetained, rec.fromBond, remainder);
        }
    }

    /// @dev Committed but didn't reveal: pay `noRevealPenalty` from collateral; rest to debt.
    function _processNoReveals(uint256 r) private {
        uint256 penalty = _config.noRevealPenalty;
        uint256 len = _members.length;
        for (uint256 i; i < len; ++i) {
            address account = _members[i];
            Commit storage c = _commits[r][account];
            if (c.commitment == bytes32(0) || c.revealed) continue;

            Member storage m = _member[account];
            uint256 taken = _min(m.collateral, penalty);
            m.collateral -= taken;
            penaltiesPool += taken;
            uint256 toDebt = penalty - taken;
            m.debt += toDebt;
            emit NoRevealPenalized(account, r, penalty, toDebt);
        }
    }

    /// @dev Highest revealed discount wins; ties go to the lowest sequence
    ///      number (earliest commitment). With no valid bids: first eligible
    ///      member in join order at discount 0; if none, first non-winner.
    function _selectWinner(uint256 r) private view returns (address winner, uint256 discount) {
        uint256 len = _members.length;
        uint64 bestSeq;
        for (uint256 i; i < len; ++i) {
            address account = _members[i];
            Commit storage c = _commits[r][account];
            if (!c.revealed) continue;
            if (winner == address(0) || c.discount > discount || (c.discount == discount && c.seq < bestSeq)) {
                winner = account;
                discount = c.discount;
                bestSeq = c.seq;
            }
        }
        if (winner != address(0)) return (winner, discount);

        for (uint256 i; i < len; ++i) {
            address account = _members[i];
            Member storage m = _member[account];
            if (!m.hasWon && !m.defaulted && _paid[r][account]) return (account, 0);
        }
        return (_firstNonWinner(), 0);
    }

    /// @dev Splits the round's funds into winner payout, commission and dividend.
    function _distribute(uint256 r, address winner, uint256 discount, bool isFinal) private {
        RoundInfo memory info;
        info.winner = winner;
        info.discount = discount;
        info.settled = true;

        uint256 available = roundFunds; // == pot - shortfall
        info.shortfall = pot() - available;

        // grossPayout = pot - D - shortfall, floored at 0. If the shortfall is
        // so large that even the discount isn't fully funded, only the funded
        // part of the discount is shared, so the books always balance.
        uint256 discountFunds = discount;
        if (available >= discount) {
            info.grossPayout = available - discount;
        } else {
            discountFunds = available;
        }

        info.commission = discountFunds * _config.commissionBps / BPS;
        uint256 dividendPool = discountFunds - info.commission + penaltiesPool + carriedDust;
        uint256 n = _config.memberCount;
        info.dividendPerMember = dividendPool / n;
        uint256 dust = dividendPool - info.dividendPerMember * n;

        roundFunds = 0;
        penaltiesPool = 0;

        if (info.dividendPerMember != 0) {
            uint256 len = _members.length;
            for (uint256 i; i < len; ++i) {
                _member[_members[i]].credit += info.dividendPerMember;
            }
        }

        if (isFinal) {
            carriedDust = 0;
            _credit(organizer, dust, PayoutReason.FinalDust);
        } else {
            carriedDust = dust;
        }
        _credit(organizer, info.commission, PayoutReason.Commission);

        info.retained = _payWinner(r, winner, info.grossPayout, isFinal);
        _rounds[r] = info;

        emit DividendCredited(r, info.dividendPerMember);
        emit RoundSettled(
            r,
            winner,
            discount,
            info.commission,
            info.dividendPerMember,
            info.grossPayout,
            info.retained,
            info.shortfall
        );
    }

    /// @dev Defaulted winners repay debt first and keep the rest locked as
    ///      retained security. Others get `gross - retention` claimable now.
    ///      No retention in the final round.
    function _payWinner(uint256 r, address winner, uint256 gross, bool isFinal) private returns (uint256 retained) {
        Member storage m = _member[winner];
        m.hasWon = true;
        m.wonRound = uint8(r);

        if (m.defaulted) {
            uint256 repaid = _min(m.debt, gross);
            if (repaid != 0) {
                m.debt -= repaid;
                recoveryPool += repaid;
                emit DebtRepaid(winner, r, repaid);
            }
            retained = gross - repaid;
            m.retainedSecurity += retained;
        } else {
            retained = isFinal ? 0 : gross * _config.winnerRetentionBps / BPS;
            m.retainedSecurity += retained;
            _credit(winner, gross - retained, PayoutReason.WinnerPayout);
        }
    }

    /// @dev At completion: net each member's outstanding debt against what
    ///      they hold, add it to the recovery pool, then fix each eligible
    ///      member's equal share. Indivisible dust goes to the organizer.
    function _finalize() private {
        uint256 len = _members.length;
        uint256 r = currentRound;
        uint256 eligible;
        for (uint256 i; i < len; ++i) {
            address account = _members[i];
            Member storage m = _member[account];
            uint256 debt = m.debt;
            if (debt != 0) {
                uint256 a = _min(m.credit, debt);
                m.credit -= a;
                debt -= a;
                uint256 b = _min(m.retainedSecurity, debt);
                m.retainedSecurity -= b;
                debt -= b;
                uint256 c = _min(m.collateral, debt);
                m.collateral -= c;
                debt -= c;
                uint256 recovered = a + b + c;
                if (recovered != 0) {
                    m.debt = debt;
                    recoveryPool += recovered;
                    emit DebtRepaid(account, r, recovered);
                }
            }
            if (!m.defaulted) ++eligible;
        }

        uint256 pool = recoveryPool;
        if (pool == 0) return;
        if (eligible == 0) {
            _recoveryForAll = true;
            eligible = len;
        }
        uint256 share = pool / eligible;
        uint256 dust = pool - share * eligible;
        recoveryShare = share;
        recoveryPool = pool - dust;
        _credit(organizer, dust, PayoutReason.FinalDust);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Payouts
    // ─────────────────────────────────────────────────────────────────────

    /// @inheritdoc IChitGroup
    /// @dev Members: collateral + retained security + leftover credit + recovery
    ///      share (debt was already netted at completion). Organizer: unused bond.
    function claimFinal() external onlyPhase(Phase.Completed) {
        address account = msg.sender;
        uint256 amount;
        if (account == organizer) {
            if (_organizerClaimed) revert AlreadyClaimed();
            _organizerClaimed = true;
            amount = bondRemaining;
            bondRemaining = 0;
        } else {
            Member storage m = _member[account];
            if (!m.isMember) revert NotMember();
            if (m.finalClaimed) revert AlreadyClaimed();
            m.finalClaimed = true;
            amount = m.collateral + m.retainedSecurity + m.credit;
            m.collateral = 0;
            m.retainedSecurity = 0;
            m.credit = 0;
            if (!m.defaulted || _recoveryForAll) {
                uint256 share = recoveryShare;
                recoveryPool -= share;
                amount += share;
            }
        }
        withdrawable[account] += amount;
        totalWithdrawable += amount;
        emit FinalClaimed(account, amount);
    }

    /// @inheritdoc IChitGroup
    function withdraw() external nonReentrant {
        uint256 amount = withdrawable[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        withdrawable[msg.sender] = 0;
        totalWithdrawable -= amount;
        emit Withdrawn(msg.sender, amount);
        _config.token.safeTransfer(msg.sender, amount);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Views
    // ─────────────────────────────────────────────────────────────────────

    function getConfig() external view returns (GroupConfig memory) {
        return _config;
    }

    function currentPhase() external view returns (Phase) {
        return _phase();
    }

    function getState() external view returns (GroupState memory s) {
        s.status = status;
        s.phase = _phase();
        s.currentRound = currentRound;
        s.totalRounds = _config.memberCount;
        if (status == Status.Active) {
            s.roundStart = roundStart[currentRound];
            (s.contributionEnd, s.graceEnd, s.commitEnd, s.revealEnd) = _phaseEnds(currentRound);
        }
        s.joinedCount = _members.length;
        s.pot = pot();
        s.bondRemaining = bondRemaining;
        s.roundFunds = roundFunds;
        s.penaltiesPool = penaltiesPool;
        s.carriedDust = carriedDust;
        s.recoveryPool = recoveryPool;
        s.blockTimestamp = block.timestamp;
    }

    function getMembers() external view returns (MemberView[] memory list) {
        uint256 len = _members.length;
        list = new MemberView[](len);
        for (uint256 i; i < len; ++i) {
            list[i] = _memberView(_members[i]);
        }
    }

    function getMember(address account) external view returns (MemberView memory) {
        return _memberView(account);
    }

    function getRound(uint256 round) external view returns (RoundInfo memory) {
        return _rounds[round];
    }

    function getCommit(uint256 round, address account) external view returns (CommitInfo memory) {
        Commit storage c = _commits[round][account];
        return CommitInfo({commitment: c.commitment, seq: c.seq, revealed: c.revealed, discount: c.discount});
    }

    /// @notice What `contribute()` would pull from `account` right now (0 if
    ///         not payable now or already paid).
    function amountDue(address account) external view returns (uint256) {
        Phase p = _phase();
        if (p != Phase.Contribution && p != Phase.Grace) return 0;
        Member storage m = _member[account];
        if (!m.isMember || _paid[currentRound][account]) return 0;
        uint256 c = _config.contributionAmount;
        uint256 due = c - _min(m.credit, c);
        if (p == Phase.Grace) due += _config.latePenalty;
        return due;
    }

    function isEligibleToBid(address account) external view returns (bool) {
        Member storage m = _member[account];
        return status == Status.Active && currentRound < _config.memberCount && m.isMember && !m.defaulted
            && !m.hasWon && _paid[currentRound][account];
    }

    function isMember(address account) external view returns (bool) {
        return _member[account].isMember;
    }

    function pot() public view returns (uint256) {
        return uint256(_config.memberCount) * _config.contributionAmount;
    }

    function maxDiscount() public view returns (uint256) {
        return pot() * _config.maxDiscountBps / BPS;
    }

    function totalRounds() external view returns (uint256) {
        return _config.memberCount;
    }

    /// @notice Everything this contract owes to someone. The solvency
    ///         invariant is `token.balanceOf(this) >= totalLiabilities()`.
    function totalLiabilities() external view returns (uint256 total) {
        total = totalWithdrawable + bondRemaining + roundFunds + penaltiesPool + carriedDust + recoveryPool;
        uint256 len = _members.length;
        for (uint256 i; i < len; ++i) {
            Member storage m = _member[_members[i]];
            total += m.collateral + m.retainedSecurity + m.credit;
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Internal helpers
    // ─────────────────────────────────────────────────────────────────────

    function _phase() private view returns (Phase) {
        Status s = status;
        if (s == Status.Open) return Phase.Open;
        if (s == Status.Completed) return Phase.Completed;
        if (s == Status.Cancelled) return Phase.Cancelled;

        uint256 r = currentRound;
        (uint256 contributionEnd, uint256 graceEnd, uint256 commitEnd, uint256 revealEnd) = _phaseEnds(r);
        uint256 t = block.timestamp;
        if (t < contributionEnd) return Phase.Contribution;
        if (t < graceEnd) return Phase.Grace;
        if (r == _config.memberCount) return Phase.AwaitingSettlement; // no auction in the final round
        if (t < commitEnd) return Phase.Commit;
        if (t < revealEnd) return Phase.Reveal;
        return Phase.AwaitingSettlement;
    }

    function _phaseEnds(uint256 r)
        private
        view
        returns (uint256 contributionEnd, uint256 graceEnd, uint256 commitEnd, uint256 revealEnd)
    {
        contributionEnd = roundStart[r] + _config.contributionWindow;
        graceEnd = contributionEnd + _config.gracePeriod;
        if (r == _config.memberCount) {
            commitEnd = graceEnd;
            revealEnd = graceEnd;
        } else {
            commitEnd = graceEnd + _config.commitDuration;
            revealEnd = commitEnd + _config.revealDuration;
        }
    }

    function _memberView(address account) private view returns (MemberView memory v) {
        Member storage m = _member[account];
        v.account = account;
        v.joinOrder = m.joinOrder;
        v.collateral = m.collateral;
        v.retainedSecurity = m.retainedSecurity;
        v.credit = m.credit;
        v.debt = m.debt;
        v.defaulted = m.defaulted;
        v.hasWon = m.hasWon;
        v.wonRound = m.wonRound;
        v.paidCurrentRound = currentRound != 0 && _paid[currentRound][account];
        v.finalClaimed = m.finalClaimed;
    }

    function _firstNonWinner() private view returns (address) {
        uint256 len = _members.length;
        for (uint256 i; i < len; ++i) {
            if (!_member[_members[i]].hasWon) return _members[i];
        }
        // Unreachable: round r always has N - r + 1 >= 1 non-winners.
        revert NotEligible();
    }

    function _addInvitees(address[] calldata accounts) private {
        if (accounts.length > ChitConfigLib.MAX_INVITEES_PER_CALL) revert TooManyInvitees();
        for (uint256 i; i < accounts.length; ++i) {
            address a = accounts[i];
            if (a == address(0) || a == organizer) revert InvalidInvitee();
            if (!isInvited[a]) {
                isInvited[a] = true;
                emit MemberInvited(a);
            }
        }
    }

    function _credit(address account, uint256 amount, PayoutReason reason) private {
        if (amount == 0) return;
        withdrawable[account] += amount;
        totalWithdrawable += amount;
        emit PayoutCredited(account, amount, reason);
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title IChitGroup
/// @notice Types, events, errors and external functions of a ChitChain group.
interface IChitGroup {
    // ─────────────────────────────────────────────────────────────────────
    // Types
    // ─────────────────────────────────────────────────────────────────────

    /// @notice Parameters fixed at creation. Rounds always equal `memberCount`.
    struct GroupConfig {
        string name;
        string description;
        bool inviteOnly;
        IERC20 token;
        uint256 contributionAmount; // C, per member per round
        uint8 memberCount; // N, 3..20 (also the number of rounds)
        uint256 collateralAmount; // per member, >= C
        uint256 organizerBond; // may be 0
        uint16 maxDiscountBps; // 1..5000, % of pot
        uint16 commissionBps; // 0..2000, % of the winning discount
        uint16 winnerRetentionBps; // 0..10000, % of the winner's gross payout
        uint256 latePenalty; // flat, paid during grace (or recovered on default)
        uint256 noRevealPenalty; // flat, for commit-without-reveal
        uint32 contributionWindow;
        uint32 gracePeriod;
        uint32 commitDuration;
        uint32 revealDuration;
    }

    enum Status {
        Open,
        Active,
        Completed,
        Cancelled
    }

    enum Phase {
        Open,
        Contribution,
        Grace,
        Commit,
        Reveal,
        AwaitingSettlement,
        Completed,
        Cancelled
    }

    enum PayoutReason {
        WinnerPayout,
        Commission,
        CollateralRefund,
        BondRefund,
        FinalDust
    }

    struct GroupState {
        Status status;
        Phase phase;
        uint256 currentRound; // 0 while Open; 1..N while Active; N once Completed
        uint256 totalRounds;
        uint256 roundStart;
        uint256 contributionEnd;
        uint256 graceEnd;
        uint256 commitEnd; // == graceEnd in the final round
        uint256 revealEnd; // == graceEnd in the final round
        uint256 joinedCount;
        uint256 pot;
        uint256 bondRemaining;
        uint256 roundFunds;
        uint256 penaltiesPool;
        uint256 carriedDust;
        uint256 recoveryPool;
        uint256 blockTimestamp;
    }

    struct MemberView {
        address account;
        uint8 joinOrder; // 1-based
        uint256 collateral;
        uint256 retainedSecurity;
        uint256 credit;
        uint256 debt;
        bool defaulted;
        bool hasWon;
        uint8 wonRound; // 0 if not won
        bool paidCurrentRound;
        bool finalClaimed;
    }

    struct RoundInfo {
        address winner;
        uint256 discount;
        uint256 commission;
        uint256 dividendPerMember;
        uint256 grossPayout;
        uint256 retained;
        uint256 shortfall;
        bool settled;
    }

    struct CommitInfo {
        bytes32 commitment;
        uint64 seq;
        bool revealed;
        uint256 discount; // only meaningful once revealed
    }

    // ─────────────────────────────────────────────────────────────────────
    // Events
    // ─────────────────────────────────────────────────────────────────────

    event MemberInvited(address indexed account);
    event InviteeRemoved(address indexed account);
    event MemberJoined(address indexed member, uint8 joinOrder, uint256 collateral);
    event MemberLeft(address indexed member, uint256 refunded);
    event GroupStarted(uint256 startTime);
    event GroupCancelled();
    event RoundStarted(uint256 indexed round, uint256 startTime);
    event ContributionPaid(
        address indexed member, uint256 indexed round, uint256 amount, uint256 creditUsed, bool late
    );
    event BidCommitted(address indexed member, uint256 indexed round, uint64 seq);
    event BidRevealed(address indexed member, uint256 indexed round, uint256 discount);
    /// @param amount penalty charged; @param toDebt part of it that collateral couldn't cover
    event NoRevealPenalized(address indexed member, uint256 indexed round, uint256 amount, uint256 toDebt);
    event MemberDefaulted(address indexed member, uint256 indexed round);
    /// @param shortfall amount (dues + penalty) that no layer could cover; added to `debt`
    event CollateralSeized(
        address indexed member,
        uint256 indexed round,
        uint256 fromCollateral,
        uint256 fromRetained,
        uint256 fromBond,
        uint256 shortfall
    );
    event DebtRepaid(address indexed member, uint256 indexed round, uint256 amount);
    event RoundSettled(
        uint256 indexed round,
        address indexed winner,
        uint256 discount,
        uint256 commission,
        uint256 dividendPerMember,
        uint256 grossPayout,
        uint256 retained,
        uint256 shortfall
    );
    event DividendCredited(uint256 indexed round, uint256 perMember);
    event PayoutCredited(address indexed account, uint256 amount, PayoutReason reason);
    event Withdrawn(address indexed account, uint256 amount);
    event FinalClaimed(address indexed account, uint256 amount);
    event GroupCompleted();

    // ─────────────────────────────────────────────────────────────────────
    // Errors
    // ─────────────────────────────────────────────────────────────────────

    // config validation
    error InvalidToken();
    error InvalidName();
    error DescriptionTooLong();
    error InvalidContribution();
    error InvalidMemberCount();
    error CollateralTooLow();
    error AmountTooLarge();
    error InvalidMaxDiscount();
    error InvalidCommission();
    error InvalidRetention();
    error InvalidDuration();
    error InvalidOrganizer();
    error InviteesNotAllowed();
    error TooManyInvitees();
    error InvalidInvitee();

    // lifecycle and access
    error NotOrganizer();
    error NotMember();
    error OrganizerCannotJoin();
    error AlreadyMember();
    error GroupFull();
    error GroupNotFull();
    error NotInvited();
    error WrongPhase(Phase expected, Phase actual);

    // contributions and auction
    error AlreadyPaid();
    error AlreadyWon();
    error NotEligible();
    error InvalidCommitment();
    error NoCommitment();
    error AlreadyRevealed();
    error CommitmentMismatch();
    error DiscountTooHigh();

    // payouts
    error NothingToWithdraw();
    error AlreadyClaimed();

    // ─────────────────────────────────────────────────────────────────────
    // Functions
    // ─────────────────────────────────────────────────────────────────────

    function initialize(GroupConfig calldata cfg, address organizer_, address[] calldata invitees) external;

    function addInvitees(address[] calldata accounts) external;
    function removeInvitees(address[] calldata accounts) external;
    function join() external;
    function leave() external;
    function cancel() external;
    function start() external;

    function contribute() external;
    function commitBid(bytes32 commitment) external;
    function revealBid(uint256 discount, bytes32 salt) external;
    function settleRound() external;

    function claimFinal() external;
    function withdraw() external;

    function factory() external view returns (address);
    function organizer() external view returns (address);
    function getConfig() external view returns (GroupConfig memory);
    function getState() external view returns (GroupState memory);
    function currentPhase() external view returns (Phase);
    function getMembers() external view returns (MemberView[] memory);
    function getMember(address account) external view returns (MemberView memory);
    function getRound(uint256 round) external view returns (RoundInfo memory);
    function getCommit(uint256 round, address account) external view returns (CommitInfo memory);
    function amountDue(address account) external view returns (uint256);
    function withdrawable(address account) external view returns (uint256);
    function isEligibleToBid(address account) external view returns (bool);
    function isMember(address account) external view returns (bool);
    function isInvited(address account) external view returns (bool);
    function pot() external view returns (uint256);
    function maxDiscount() external view returns (uint256);
    function totalRounds() external view returns (uint256);
    function totalLiabilities() external view returns (uint256);
}

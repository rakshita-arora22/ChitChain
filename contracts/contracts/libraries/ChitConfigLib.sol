// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IChitGroup} from "../interfaces/IChitGroup.sol";

/// @title ChitConfigLib
/// @notice Validation shared by ChitFactory.createGroup and ChitGroup.initialize,
///         so both enforce exactly the same bounds.
library ChitConfigLib {
    uint8 internal constant MIN_MEMBERS = 3;
    uint8 internal constant MAX_MEMBERS = 20;
    uint16 internal constant MAX_DISCOUNT_BPS = 5000; // 50% of pot
    uint16 internal constant MAX_COMMISSION_BPS = 2000; // 20% of the discount
    uint16 internal constant BPS = 10_000;
    uint32 internal constant MAX_DURATION = 30 days;
    uint256 internal constant MAX_NAME_BYTES = 64;
    uint256 internal constant MAX_DESCRIPTION_BYTES = 512;
    uint256 internal constant MAX_INVITEES_PER_CALL = 100;
    /// @dev Ceiling on every token amount so N * C * BPS can never overflow.
    uint256 internal constant MAX_AMOUNT = type(uint128).max;

    function validate(IChitGroup.GroupConfig calldata cfg) internal pure {
        if (address(cfg.token) == address(0)) revert IChitGroup.InvalidToken();

        uint256 nameLen = bytes(cfg.name).length;
        if (nameLen == 0 || nameLen > MAX_NAME_BYTES) revert IChitGroup.InvalidName();
        if (bytes(cfg.description).length > MAX_DESCRIPTION_BYTES) revert IChitGroup.DescriptionTooLong();

        if (cfg.memberCount < MIN_MEMBERS || cfg.memberCount > MAX_MEMBERS) {
            revert IChitGroup.InvalidMemberCount();
        }

        if (cfg.contributionAmount == 0) revert IChitGroup.InvalidContribution();
        if (
            cfg.contributionAmount > MAX_AMOUNT || cfg.collateralAmount > MAX_AMOUNT
                || cfg.organizerBond > MAX_AMOUNT || cfg.latePenalty > MAX_AMOUNT
                || cfg.noRevealPenalty > MAX_AMOUNT
        ) revert IChitGroup.AmountTooLarge();
        if (cfg.collateralAmount < cfg.contributionAmount) revert IChitGroup.CollateralTooLow();

        if (cfg.maxDiscountBps == 0 || cfg.maxDiscountBps > MAX_DISCOUNT_BPS) {
            revert IChitGroup.InvalidMaxDiscount();
        }
        if (cfg.commissionBps > MAX_COMMISSION_BPS) revert IChitGroup.InvalidCommission();
        if (cfg.winnerRetentionBps > BPS) revert IChitGroup.InvalidRetention();

        // Contribution, commit and reveal windows must exist; grace may be 0.
        if (
            cfg.contributionWindow == 0 || cfg.commitDuration == 0 || cfg.revealDuration == 0
                || cfg.contributionWindow > MAX_DURATION || cfg.gracePeriod > MAX_DURATION
                || cfg.commitDuration > MAX_DURATION || cfg.revealDuration > MAX_DURATION
        ) revert IChitGroup.InvalidDuration();
    }
}

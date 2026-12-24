// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IChitGroup} from "./IChitGroup.sol";

/// @title IChitFactory
/// @notice Deploys ChitGroup clones and indexes them by organizer and member.
interface IChitFactory {
    event GroupCreated(
        address indexed group,
        address indexed organizer,
        IERC20 indexed token,
        uint256 groupIndex,
        string name
    );

    error InvalidImplementation();
    error NotGroup();

    function createGroup(IChitGroup.GroupConfig calldata cfg, address[] calldata invitees)
        external
        returns (address group);

    /// @notice Called by a registered group when a member joins.
    function onMemberJoined(address member) external;

    /// @notice Called by a registered group when a member leaves while Open.
    function onMemberLeft(address member) external;

    function implementation() external view returns (address);
    function groupCount() external view returns (uint256);
    function getGroups(uint256 offset, uint256 limit) external view returns (address[] memory);
    function groupsOf(address member) external view returns (address[] memory);
    function groupsByOrganizer(address organizer) external view returns (address[] memory);
    function isGroup(address group) external view returns (bool);
}

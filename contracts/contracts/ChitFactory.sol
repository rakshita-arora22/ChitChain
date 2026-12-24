// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";

import {IChitGroup} from "./interfaces/IChitGroup.sol";
import {IChitFactory} from "./interfaces/IChitFactory.sol";
import {ChitConfigLib} from "./libraries/ChitConfigLib.sol";

/// @title ChitFactory
/// @notice Creates ChitGroup instances as EIP-1167 minimal proxies and keeps
///         a registry of groups, indexed by organizer and by member.
/// @dev No owner and no admin functions: anyone can create a group, and the
///      implementation address is fixed at deployment.
contract ChitFactory is IChitFactory {
    using SafeERC20 for IERC20;

    /// @inheritdoc IChitFactory
    address public immutable implementation;

    address[] private _groups;
    mapping(address => bool) public isGroup;
    mapping(address => address[]) private _groupsByOrganizer;
    mapping(address => address[]) private _groupsOf;
    /// @dev member => group => 1-based index in _groupsOf[member] (0 = absent)
    mapping(address => mapping(address => uint256)) private _groupsOfIndex;

    modifier onlyGroup() {
        if (!isGroup[msg.sender]) revert NotGroup();
        _;
    }

    constructor(address implementation_) {
        if (implementation_.code.length == 0) revert InvalidImplementation();
        implementation = implementation_;
    }

    /// @inheritdoc IChitFactory
    /// @dev The organizer must first approve this factory for `cfg.organizerBond`.
    ///      Clone, initialize and bond transfer happen atomically: the bond goes
    ///      straight from the organizer to the new group.
    function createGroup(IChitGroup.GroupConfig calldata cfg, address[] calldata invitees)
        external
        returns (address group)
    {
        ChitConfigLib.validate(cfg);

        group = Clones.clone(implementation);
        isGroup[group] = true;
        uint256 index = _groups.length;
        _groups.push(group);
        _groupsByOrganizer[msg.sender].push(group);

        IChitGroup(group).initialize(cfg, msg.sender, invitees);

        emit GroupCreated(group, msg.sender, cfg.token, index, cfg.name);

        if (cfg.organizerBond != 0) {
            cfg.token.safeTransferFrom(msg.sender, group, cfg.organizerBond);
        }
    }

    /// @inheritdoc IChitFactory
    function onMemberJoined(address member) external onlyGroup {
        if (_groupsOfIndex[member][msg.sender] != 0) return;
        _groupsOf[member].push(msg.sender);
        _groupsOfIndex[member][msg.sender] = _groupsOf[member].length;
    }

    /// @inheritdoc IChitFactory
    function onMemberLeft(address member) external onlyGroup {
        uint256 idx = _groupsOfIndex[member][msg.sender];
        if (idx == 0) return;
        address[] storage list = _groupsOf[member];
        uint256 last = list.length;
        if (idx != last) {
            address moved = list[last - 1];
            list[idx - 1] = moved;
            _groupsOfIndex[member][moved] = idx;
        }
        list.pop();
        delete _groupsOfIndex[member][msg.sender];
    }

    /// @inheritdoc IChitFactory
    function groupCount() external view returns (uint256) {
        return _groups.length;
    }

    /// @inheritdoc IChitFactory
    function getGroups(uint256 offset, uint256 limit) external view returns (address[] memory page) {
        uint256 total = _groups.length;
        if (offset >= total) return new address[](0);
        uint256 end = limit > total - offset ? total : offset + limit;
        page = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = _groups[i];
        }
    }

    /// @inheritdoc IChitFactory
    function groupsOf(address member) external view returns (address[] memory) {
        return _groupsOf[member];
    }

    /// @inheritdoc IChitFactory
    function groupsByOrganizer(address organizer) external view returns (address[] memory) {
        return _groupsByOrganizer[organizer];
    }
}

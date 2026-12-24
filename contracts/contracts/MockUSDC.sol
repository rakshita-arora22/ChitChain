// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockUSDC
/// @notice Testnet-only 6-decimal stablecoin for ChitChain. Has no value.
/// @dev Anyone can call `faucet()` once per hour. The owner can mint freely
///      (used by the seed script to fund demo wallets).
contract MockUSDC is ERC20, Ownable {
    /// @notice Amount minted per faucet call: 10,000 mUSDC.
    uint256 public constant FAUCET_AMOUNT = 10_000 * 10 ** 6;

    /// @notice Minimum time between two faucet calls from the same address.
    uint256 public constant FAUCET_COOLDOWN = 1 hours;

    /// @notice Timestamp of each address's last faucet call.
    mapping(address => uint256) public lastFaucetAt;

    error FaucetCooldown(uint256 availableAt);

    event FaucetUsed(address indexed account, uint256 amount);

    constructor() ERC20("Mock USD Coin", "mUSDC") Ownable(msg.sender) {}

    /// @inheritdoc ERC20
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Mints 10,000 mUSDC to the caller. One call per hour per address.
    function faucet() external {
        uint256 last = lastFaucetAt[msg.sender];
        if (last != 0 && block.timestamp < last + FAUCET_COOLDOWN) {
            revert FaucetCooldown(last + FAUCET_COOLDOWN);
        }
        lastFaucetAt[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
        emit FaucetUsed(msg.sender, FAUCET_AMOUNT);
    }

    /// @notice Timestamp from which `account` can call the faucet again (0 = now).
    function faucetAvailableAt(address account) external view returns (uint256) {
        uint256 last = lastFaucetAt[account];
        if (last == 0 || block.timestamp >= last + FAUCET_COOLDOWN) return 0;
        return last + FAUCET_COOLDOWN;
    }

    /// @notice Owner-only mint, used by deployment and seed scripts.
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}

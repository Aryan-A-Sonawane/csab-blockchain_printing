// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title PrintRegistry
 * @notice Manages a directory of registered, trusted print shops.
 *         Only registered shops can claim print jobs.
 *
 * @dev For MVP: shops self-register. For production: add an owner-approval
 *      step before a shop is marked active.
 */
contract PrintRegistry {
    struct Shop {
        address wallet;
        string name;
        string location;
        bool active;
        uint256 registeredAt;
    }

    address public immutable owner;
    mapping(address => Shop) private shops;

    event ShopRegistered(address indexed wallet, string name, string location);
    event ShopDeregistered(address indexed wallet);

    modifier onlyOwner() {
        require(msg.sender == owner, "PrintRegistry: not owner");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    /**
     * @notice Register the caller as a print shop.
     * @param name  Human-readable name of the shop.
     * @param location  Physical address / location string.
     */
    function registerShop(string calldata name, string calldata location) external {
        require(bytes(name).length > 0, "PrintRegistry: name required");
        require(bytes(location).length > 0, "PrintRegistry: location required");
        require(!shops[msg.sender].active, "PrintRegistry: already registered");

        shops[msg.sender] = Shop({
            wallet: msg.sender,
            name: name,
            location: location,
            active: true,
            registeredAt: block.timestamp
        });

        emit ShopRegistered(msg.sender, name, location);
    }

    /**
     * @notice Deregister a shop. Can be called by the shop itself or the contract owner.
     * @param shopWallet  Wallet address of the shop to deregister.
     */
    function deregisterShop(address shopWallet) external {
        require(
            msg.sender == shopWallet || msg.sender == owner,
            "PrintRegistry: unauthorized"
        );
        require(shops[shopWallet].active, "PrintRegistry: shop not registered");

        shops[shopWallet].active = false;
        emit ShopDeregistered(shopWallet);
    }

    /**
     * @notice Check if a wallet address belongs to an active, registered shop.
     */
    function isRegistered(address wallet) external view returns (bool) {
        return shops[wallet].active;
    }

    /**
     * @notice Get full shop details.
     */
    function getShop(address wallet) external view returns (Shop memory) {
        return shops[wallet];
    }
}

# ☀️ Tokenized Pay-As-You-Go Solar Kits

Welcome to an innovative Web3 solution for bringing affordable solar energy to off-grid households! This project uses the Stacks blockchain and Clarity smart contracts to enable tokenized solar kits with micro-payments, allowing users to pay small amounts over time instead of large upfront costs. It solves the real-world problem of energy access in remote or underserved areas, where traditional financing is inaccessible, by leveraging blockchain for secure, transparent, and automated payments.

## ✨ Features
🔋 Tokenized solar kits as NFTs for ownership tracking  
💸 Micro-payments via STX or custom tokens for pay-as-you-go usage  
📅 Automated activation/deactivation based on payment schedules  
🏠 User registration and profile management for households  
🔒 Escrow for secure fund handling and refunds  
📊 Usage tracking and reporting for transparency  
⚖️ Dispute resolution for fair conflict handling  
🌍 Oracle integration for real-world data (e.g., energy usage verification)  
💰 Incentive rewards for timely payments or referrals  

## 🛠 How It Works
This project involves 8 smart contracts written in Clarity to manage the entire ecosystem securely on the Stacks blockchain. Here's a high-level overview:

### Smart Contracts Overview
1. **UserRegistry.clar**: Handles household registration, storing user details and linking to wallet addresses.  
2. **KitNFT.clar**: Mints and manages NFTs representing solar kits, including transfer and ownership proofs.  
3. **PaymentToken.clar**: Defines a custom fungible token (or integrates STX) for micro-payments.  
4. **LeasingContract.clar**: Manages pay-as-you-go leases, setting terms like payment intervals and total cost.  
5. **ActivationManager.clar**: Automatically activates/deactivates kits based on payment status (e.g., via IoT signals).  
6. **EscrowVault.clar**: Holds payments in escrow, releasing funds to providers upon milestones.  
7. **UsageOracle.clar**: Integrates external data feeds for verifying real energy usage and compliance.  
8. **DisputeResolver.clar**: Allows arbitration for issues like kit malfunctions, with voting or admin resolution.

**For Households (Users)**  
- Register your profile using the UserRegistry contract.  
- Select a solar kit and mint it as an NFT via KitNFT.  
- Agree to lease terms in LeasingContract and start making micro-payments with PaymentToken.  
- The ActivationManager keeps your kit powered on as long as payments are up-to-date.  
- Track usage and make claims if needed through DisputeResolver.  

**For Providers (Solar Companies)**  
- Mint kits as NFTs and set lease terms.  
- Receive automated payments from EscrowVault.  
- Use UsageOracle to monitor kit performance and verify data.  
- Handle disputes fairly to maintain trust.  

**For Everyone**  
- Query kit status or ownership anytime for transparency.  
- Earn rewards for consistent payments or referrals to grow the network.  

Boom! Affordable, reliable solar energy without the barriers—powered by blockchain!
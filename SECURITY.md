# Security

How Bank CLI for Agents protects your bank data, what it can't protect you from, and what to do if your computer gets lost.

**Found a security problem?** Please [report it privately](https://github.com/sbroenne/bank-cli-for-agents/security/advisories/new), not as a public issue. Leave out real bank data.

## It can only read

There is no payment code in this program. It only sends requests from a short fixed list, and only to Enable Banking. Anything else is refused before it leaves your computer. The list is at the top of [`src/bank.ts`](src/bank.ts).

## How the key is protected

Enable Banking recognises your computer by a secret key. Setup creates it and ties it to the security chip in your computer.

- **Windows:** the key is created inside the chip and can't be copied out, not even by this program. The chip only answers requests to sign.
- **Mac:** Apple's chip can't hold the type of key Enable Banking needs. The key is therefore saved locked, and only the chip in this Mac can unlock it. A small helper unlocks it for a moment to sign, then wipes it. The [helper's source](helper/main.swift) is in this project.
- **No weaker fallback:** without a usable chip, setup stops.
- **No backup:** if the chip is reset, run `bank-cli-for-agents setup --start-over` and connect your banks again.

## How your data is protected

- Transactions and balances are never saved.
- The list of your accounts and the access to your banks are kept in one encrypted file. A copy of it is useless on another computer.
- Account numbers and payment texts are passed on to your agent as the bank sent them.
- The program has one outside part, [Commander](https://github.com/tj/commander.js), which reads the command line. It is fixed to an exact version. Nothing runs during installation.

## What it can't protect you from

- **A harmful program running under your user account.** It can ask the chip to use the key, and so can read your bank data. You are not asked for each use, because agents must be able to work alone. On a Mac, such a program could also catch the key in the moment it is used.
- **What your agent sees, its provider sees.** Everything this program prints for your agent goes to the AI service you use.
- **Messages aimed at your agent.** Anyone can send you a small payment with a text in it, and that text could contain instructions for your agent. The [notes for agents](AGENTS.md) say to ignore them, but no agent is perfect.
- **Someone who gets into your Enable Banking account** can change its settings. Protect it, and its email address, with a second sign-in step.

## If your computer is lost or infected

Delete its application in the [Enable Banking control panel](https://enablebanking.com/cp/applications). Use a separate application for each computer, so the others keep working.

## Remove everything

1. End the access to each bank: `bank-cli-for-agents disconnect "Example Bank"`
2. Delete the application in the [Enable Banking control panel](https://enablebanking.com/cp/applications).
3. Delete the folder with the saved data:
   - Windows: `%LOCALAPPDATA%\bank-cli-for-agents`
   - Mac: `~/Library/Application Support/bank-cli-for-agents`
4. Remove the program: `npm uninstall --global bank-cli-for-agents`

On Windows, two unused keys stay in the chip. They are harmless.

<img src="https://raw.githubusercontent.com/sbroenne/bank-cli-for-agents/main/assets/logo.svg" alt="Bank CLI for Agents logo: a bank roof above a command prompt" width="96" height="96">

# Bank CLI for Agents

**A small, read-only bank tool for AI agents on Windows and Mac.**

It lets an AI agent such as Claude, Copilot, Codex or OpenClaw read your bank balances and transactions through [Enable Banking](https://enablebanking.com). The agent then does the thinking: totals, comparisons, charts, whatever you ask for. No server, no MCP, no cloud service of ours.

It cannot move money. There is no payment code in it.

> **This is an early version.** It has been tried with two real banks (DKB and Trade Republic) on Windows. On a Mac with an Apple processor it installs and starts, but it has not been used with a real bank there yet. It has not been tried on an older Intel Mac. If something does not work with your bank, please [open an issue](https://github.com/sbroenne/bank-cli-for-agents/issues), without real bank data in it.

## Example

You ask your agent: *"How much did I spend on groceries last month?"*

The agent runs:

```
bank-cli-for-agents export --since 2026-05-01
```

and gets data it can work with (made-up example):

```json
{
  "id": "5d1c0f6b2a9e4c37",
  "account": "a3f09b7714c2de58",
  "date": "2026-05-12",
  "value_date": null,
  "amount": -23.8,
  "currency": "EUR",
  "counterparty": "Example Supermarket",
  "counterparty_account": "DE02120300000000202051",
  "description": "Card payment 12.05.",
  "status": "booked",
  "balance_after": null,
  "merchant_category_code": "5411",
  "own_transfer": null
}
```

## Based on BankMCP

This project builds on [BankMCP](https://github.com/noskillish/bankmcp) by Nils Smed. The connection to Enable Banking and the clean-up of transactions started from his code, used under its [MIT licence](LICENSE). Thank you, Nils!

**Why a separate project?** There were two reasons:

- **Smaller.** BankMCP adds your bank to AI apps through MCP, a standard way to connect tools to them. Agents that can already run commands only need the data and can do the calculations themselves.
- **Tighter protection on one computer.** BankMCP also runs on servers and many kinds of computers. We only support Windows and Mac, so we can rely on their security chips.

| | BankMCP | bank-cli-for-agents |
|---|---|---|
| **How it is used** | Connected to an AI app through MCP | Commands an agent runs |
| **Where it runs** | Your computer or your own server | Only your Windows PC or Mac |
| **Analysis** | Search, monthly summaries and alerts built in | Left to the agent |
| **Enable Banking key** | Saved as a file | Tied to your computer's security chip, useless elsewhere |
| **Web pages** | Runs a small web server for setup and bank logins | None, you paste the address into the terminal |
| **Bank access lasts** | Up to 180 days | 90 days unless you choose otherwise |

Neither can move money, and neither saves your transactions. Neither can protect you from a harmful program already running under your user account. See [Security](#security) for the details.

**Choose BankMCP** if you want to use it on your phone or in claude.ai, get alerts, or run it on a server. **Choose this project** if your agent can run commands and you want the key and bank access tied to one computer.

## What you need

- Windows with a security chip (TPM 2.0, standard on Windows 11), or a Mac with one (Apple processor, or Intel with the T2 chip)
- [Node.js](https://nodejs.org) 24 or newer
- A free Enable Banking account, and a bank that Enable Banking supports

## Setup

You do the first three steps yourself, in your own terminal. Never let an agent create the key or connect a bank for you, and never paste the login address into a chat.

**1. Install it**

```
npm install --global bank-cli-for-agents@0.1.0
```

The exact version number means nothing changes until you decide to update.

**2. Create the key**

```
bank-cli-for-agents setup
```

This creates a secret key that is tied to your computer. It shows you the public half and how to fill in the form for a new application in the Enable Banking control panel, and then asks for the application ID. In that form, choose "Generate outside the browser and import public certificate" and skip the commands the page shows. Link only your own accounts there, so the application stays limited to them.

**3. Connect a bank**

```
bank-cli-for-agents connect "Example Bank" --country DE
```

Your browser opens the bank's own login. Afterwards it says "can't reach this page" or "localhost refused to connect". That is normal: copy the whole address of that page from the address bar and paste it into the terminal.

If you need history older than 90 days, let your agent run `export --since 2024-01-01` within an hour. Many banks send older entries only right after the login.

Access lasts up to 90 days. Run the same command again to renew it.

**4. Tell your agent**

Add this to your agent's instructions:

> For bank questions use `bank-cli-for-agents`. Run `bank-cli-for-agents --help` first and follow its rules.

[AGENTS.md](AGENTS.md) has the full notes for agents.

## Commands

| Command | Who | What it does |
|---|---|---|
| `setup` | you | Creates the key and links it to Enable Banking. `--start-over` deletes everything and begins again |
| `connect <bank> --country DE` | you | Logs in to a bank, or renews access. `--days` changes how long, `--business` is for business accounts |
| `accounts` | agent | Accounts, current balances and days of access left |
| `export [--since DATE] [--bank NAME]` | agent | Transactions from all accounts, or only the named bank, of the last 90 days unless you give a date |
| `disconnect <bank>` | you | Ends access to a bank |

Transactions are not saved, so every `export` asks the banks. They allow only a few reads a day.

Things it takes care of:

- **Every account is listed once**, also after you renew access.
- **Available money is not called your balance.** Some banks only report what you can spend, which may include an overdraft. Then `balance` is empty and a warning says why.
- **Transfers between your own accounts are marked**, even if only one of the two banks says where the money went. If neither says it, a matching amount within three days counts as a likely transfer.
- **One failing bank does not hide the others.** The result says what is missing.

## Security

**How the key is protected**

- **Windows:** the key is created inside the security chip and cannot be copied out, not even by this program. The chip only answers requests to sign.
- **Mac:** Apple's chip cannot hold the type of key Enable Banking needs. The key is therefore saved locked, and only the chip in this Mac can unlock it. Our small helper unlocks it for a moment to sign, then wipes it. The [helper's source](helper/main.swift) is in this project.
- There is no weaker fallback. Without a usable chip, setup stops.

**How your data is protected**

- Transactions and balances are never saved. The list of your accounts and the bank access are kept in one encrypted file. A copy of it is useless on another computer.
- Account numbers and payment text are included as the bank sent them.
- The program only sends requests from a short fixed list, only to Enable Banking.
- It has one outside part, [Commander](https://github.com/tj/commander.js), which reads the command line. It is fixed to an exact version. Nothing runs during installation.

**What it cannot protect you from**

- **A harmful program running under your user account** can ask the chip to use the key, and so can read your bank data. You are not asked for each use, because agents must be able to work alone. On a Mac such a program could also catch the key in the moment it is used.
- **What your agent sees, its provider sees.** Everything `export` prints goes to the AI service you use.
- **People can write to you through a payment.** A description could contain instructions aimed at your agent. The notes for agents say to ignore them, but no agent is perfect.
- **Whoever controls your Enable Banking account** can change its settings. Protect it, and its email address, with a second sign-in step.

**If your computer is lost or infected,** delete its application in the Enable Banking control panel. Use a separate application for each computer, so the others keep working.

There is no backup of the key. If the chip is reset, run `setup --start-over` and connect your banks again.

Found a security problem? Please report it privately under [Security](https://github.com/sbroenne/bank-cli-for-agents/security), not as a public issue.

## Where the data is

- Windows: `%LOCALAPPDATA%\bank-cli-for-agents`
- Mac: `~/Library/Application Support/bank-cli-for-agents`

To remove everything: `disconnect` each bank, delete the application in the Enable Banking control panel, then delete this folder and run `npm uninstall --global bank-cli-for-agents`. On Windows, two unused keys stay in the chip. They are harmless.

## Privacy

This program runs only on your computer. Its makers receive nothing: no bank data, no usage statistics, no error reports.

Your bank data goes from your bank to Enable Banking, and from there to your computer. This program passes transactions on to your agent and does not save them. Enable Banking's own privacy terms apply to its part. What you or your agent print with this program may be sent to the AI service you use, under that service's terms.

You can delete what is saved at any time, see [Where the data is](#where-the-data-is).

## Terms

This is free, open-source software under the [MIT licence](LICENSE), without any warranty. Use it only with your own accounts, or with accounts you are allowed to access. It is not financial advice. Check important numbers with your bank.

## Independent project

This project is not made, checked or endorsed by Enable Banking, any bank, BankMCP, Anthropic, GitHub, OpenAI or OpenClaw.

## Working on it

```
npm ci
npm run typecheck
npm test
npm run build
node dist/cli.js --help
```

On a Mac, also run `npm run build:mac-helper` (needs Apple's command line tools). All tests use made-up data. Set `TEST_REAL_CHIP=1` to include the real security chip; the test keys have their own names and are deleted afterwards.

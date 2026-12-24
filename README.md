<img src="https://raw.githubusercontent.com/sbroenne/bank-cli-for-agents/main/assets/logo.svg" alt="Bank CLI for Agents logo: a bank roof above a command prompt" width="96" height="96">

# Bank CLI for Agents

**Ask your AI agent about your money. It can look, but it can't touch.**

Bank CLI for Agents lets GitHub Copilot, Claude Code, Codex, OpenClaw and other agents read your bank balances and transactions. You ask in plain words, and your agent looks it up and works out the answer. It is a small command line tool for Windows and Mac, free and open source, and it reaches more than 2,700 banks in Europe.

[![Watch the film: Who's watching your money?](https://raw.githubusercontent.com/sbroenne/bank-cli-for-agents/main/assets/film.jpg)](https://youtu.be/-qjVClAY3HQ)

[Watch the film](https://youtu.be/-qjVClAY3HQ) · [Get started](#get-started) · [Is it safe?](#safe-by-design) · [npm](https://www.npmjs.com/package/bank-cli-for-agents)

## What you can ask

- "What did I spend on groceries last month?"
- "Which subscriptions could I cancel?"
- "Did any of my bills go up?"
- "Has my refund arrived?"
- "Will my money last until payday?"

Want a chart, a comparison or a spreadsheet? Just ask.

### Or let it check every morning

Many agents can run a task on a schedule, for example with an automation in the GitHub Copilot app. Give yours a morning job:

> Every morning at 7, check my bank transactions. Tell me about payments to shops I have never used before, bills that went up, and whether my money will last until payday.

![A message from your assistant at 7 in the morning: one payment to check, 240 euros a year you could save, and a warning that Friday looks tight](https://raw.githubusercontent.com/sbroenne/bank-cli-for-agents/main/assets/morning.jpg)

*A made-up example. The job has to run on the computer where you set this up, so keep it switched on.*

## How it works

![Enable Banking fetches the data from your banks if you agree, Bank CLI for Agents puts it in one list, and your AI agent answers your questions](https://raw.githubusercontent.com/sbroenne/bank-cli-for-agents/main/assets/bridge.jpg)

It works like those finance apps that show all your accounts in one place. A company called [Enable Banking](https://enablebanking.com) asks your bank for the data, but only if you say yes.

Enable Banking is based in Finland and supervised by the financial regulator there. It is connected to more than 2,700 banks in 30 European countries, and it is free for private use with your own accounts. [See if your bank is on the list](https://enablebanking.com/open-banking-apis).

1. **You say yes.** You log in to your bank in the browser and agree to share your data.
2. **Enable Banking fetches it** from your bank.
3. **Bank CLI for Agents puts it in one list,** with all your accounts side by side.
4. **Your agent reads the list** and answers your question.

It also takes care of the small things that would otherwise lead to wrong answers:

- **Transfers between your own accounts are marked,** so your agent doesn't count them as spending.
- **Every account is listed once,** even after you renew access.
- **What you can spend isn't passed off as what you have.** Some banks only report an amount that may include an overdraft. Then the result says so.
- **If one bank doesn't answer, you still get the others,** with a note about what is missing.

## Safe by design

- **It can't move money.** There is no payment code in it, and there never will be.
- **Your bank password stays out of it.** You log in to your bank in the browser. Neither this tool nor your agent sees it.
- **The key is locked to your computer** by its security chip. Copied files are useless anywhere else.
- **Your transactions are never saved,** and nothing is sent to us.

Three things to keep in mind:

- **The company behind your agent sees what your agent reads.** Choose one you trust.
- **A harmful program on your computer** could read your bank data too.
- **Anyone can send you a payment with a message in it,** even one meant to mislead your agent. Agents are told to ignore such messages, but none of them is perfect.

[Security](SECURITY.md) explains all of this in detail, and what to do if your computer gets lost.

## Get started

You need:

- A Windows PC or a Mac with a security chip. Windows 11 PCs have one (TPM 2.0), and so do Macs with an Apple processor or the T2 chip.
- [Node.js](https://nodejs.org) 24 or newer
- An account at a [bank on the list](https://enablebanking.com/open-banking-apis)

The first three steps are for you, in your own terminal. Don't leave them to an agent, and never paste the login address into a chat. The [step-by-step guide](SETUP.md) shows you what to enter and which buttons to press.

**1. Install it**

```
npm install --global bank-cli-for-agents@0.1.1
```

The version number is there on purpose: nothing changes until you decide to update.

**2. Register your computer**

```
bank-cli-for-agents setup
```

This creates a secret key that is locked to your computer. You then register it with Enable Banking, which is free, and tell them which accounts are yours. [Here is how](SETUP.md#part-1-register-your-computer).

**3. Connect your bank**

```
bank-cli-for-agents connect "Example Bank" --country DE
```

Use the name of your bank and the two letters of its country, such as DE for Germany. Your browser opens your bank's login. You already logged in there once in step 2, and doing it again is normal: this time, your computer gets access.

When you are done, the browser says it can't reach the page. That is normal: copy the whole address of that page and paste it into the terminal.

**4. Tell your agent**

Add this to your agent's instructions:

> For questions about my money, use `bank-cli-for-agents`. Run `bank-cli-for-agents --help` first and follow its rules.

That's it. Ask your first question!

**Good to know**

- Access normally lasts 90 days. Run the same `connect` command again to renew it.
- Want to add another bank, or did something go wrong? [The guide helps](SETUP.md#later).
- Need older history? Many banks only send entries older than 90 days right after you connect. Let your agent run `bank-cli-for-agents export --since 2024-01-01` within an hour.
- To update, run the command from step 1 again. This page always shows the newest version, and your banks stay connected.

## Commands

| Command | Run by | What it does |
|---|---|---|
| `accounts` | Agent | Shows your accounts, their balances and how many days of access are left |
| `export` | Agent | Lists the transactions of the last 90 days. `--since 2026-01-01` picks another start date, `--bank "Example Bank"` reads only one bank |
| `setup` | Only&nbsp;you | Creates the key and links it to Enable Banking. `--start-over` deletes everything and begins again |
| `connect` | Only&nbsp;you | Connects a bank or renews access. `--business` is for business accounts, `--days` changes how long access lasts |
| `disconnect` | Only&nbsp;you | Ends access to a bank |

Balances and transactions are never saved, so `accounts` and `export` ask your banks each time. Banks allow only a few reads a day.

<details>
<summary>What your agent gets (made-up example)</summary>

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

</details>

The [notes for agents](AGENTS.md) explain how to read the results and what to do when something fails.

## Privacy

This program runs only on your computer. Its makers receive nothing: no bank data, no usage statistics, no error reports.

Your bank data goes from your bank to Enable Banking, and from there to your computer. This program passes transactions on to your agent and does not save them. Enable Banking's own privacy terms apply to its part. What you or your agent print with this program may be sent to the AI service you use, under that service's terms.

You can [remove everything](SECURITY.md#remove-everything) at any time.

## Terms

This is free, open-source software under the [MIT licence](LICENSE), without any warranty. Use it only with your own accounts, or with accounts you are allowed to access. It is not financial advice. Check important numbers with your bank.

## Independent project

This project is not made, checked or endorsed by Enable Banking, any bank, Anthropic, GitHub, OpenAI or OpenClaw.

## For developers

```
npm ci
npm run typecheck
npm test
npm run build
node dist/cli.js --help
```

On a Mac, also run `npm run build:mac-helper` (needs Apple's command line tools). All tests use made-up data. Set `TEST_REAL_CHIP=1` to include the real security chip; the test keys have their own names and are deleted afterwards.

The film was made by Claude Opus 5.6 in GitHub Copilot, with [HyperFrames](https://github.com/heygen-com/hyperframes), which turns code into video. [See how it is built](videos/bank-cli-intro/README.md).

## Thanks to BankMCP

This project builds on [BankMCP](https://github.com/noskillish/bankmcp) by Nils Smed. The connection to Enable Banking and the clean-up of transactions started from his code, used under its [MIT licence](LICENSE). Thank you, Nils!

**Which one is for you?** BankMCP connects your bank to AI apps such as claude.ai, also on your phone. It has alerts built in and can run on a server. Bank CLI for Agents is for agents that can run commands on your PC or Mac, with the key locked to that one computer. The two projects are independent of each other.

# Connect your bank, step by step

First you register your computer with [Enable Banking](README.md#how-it-works), the company that asks your bank for the data. You do that only once. Then you connect your bank, and your agent can answer your questions.

You need:

- Bank CLI for Agents, [already installed](README.md#get-started)
- The login for your bank, which has to be [on Enable Banking's list](https://enablebanking.com/open-banking-apis)
- An email address

**You will log in to your bank twice.** The first login shows Enable Banking which accounts are yours. The second one lets your computer read them. That is how it is meant to be.

These steps are for you, in your own terminal. Don't leave them to an agent.

## Part 1: Register your computer

### 1. Start setup

```
bank-cli-for-agents setup
```

This creates your key and shows a block of text that starts with `-----BEGIN PUBLIC KEY-----`. You need it in step 3, so leave the terminal open. The numbered list it shows is the short version of steps 2 to 5 below.

### 2. Sign in at Enable Banking

Open [enablebanking.com/cp/applications](https://enablebanking.com/cp/applications) and enter your email address. There is no password: you get an email with a link that signs you in. If you are new, this also creates your free account.

You may land on your profile page. Then choose **API applications** in the menu at the top.

### 3. Fill in the form

Look for the form "Add a new application". "Application" is Enable Banking's word for a program that may ask for your data. Here, that is Bank CLI for Agents on this computer.

| On the page | What to choose or enter |
|---|---|
| Environment | **Production** |
| Private key | **Generate outside the browser and import public certificate**. The other choice is already selected, so change it |
| Application name | Anything, for example `My PC` |
| Allowed redirect URLs | `https://localhost:8765/callback` |
| Application description | Anything, for example `My own accounts` |
| Email for data protection matters | Your email address |
| Privacy URL | `https://github.com/sbroenne/bank-cli-for-agents#privacy` |
| Terms URL | `https://github.com/sbroenne/bank-cli-for-agents#terms` |
| Commands | Skip them. You already have your key |
| Public certificate | The whole block of text from your terminal, with its first and last line. It is safe to share |

Then press **Register**.

### 4. Link your accounts

1. Press **Activate by linking accounts**. The other button, "Request activation", is for companies.
2. Choose your country, your bank, and "personal" or "business". Then press **Link**. The page says "ASPSP" where it means your bank.
3. Press **Continue authentication**, log in to your bank and agree. If it asks which accounts to share, choose every account you want to ask about.

Only the accounts you link here can be read later. To link another bank, press **Link accounts** and do the same again.

Your application is now marked "Active" and "Restricted". That is exactly right: it works, but only with your own accounts.

*Want to see what this looks like? Enable Banking has [pictures of these pages](https://enablebanking.com/docs/api/linked-accounts/).*

### 5. Copy the application ID

It is the long code in brackets, next to the name of your application. Paste it into the terminal, where setup is waiting.

When you see "Enable Banking accepted this computer", part 1 is done.

## Part 2: Connect your bank

### 6. Start the login

```
bank-cli-for-agents connect "Example Bank" --country DE
```

Use the same bank and country as in step 4. Put the name of your bank between the quotation marks, and the two letters of the country at the end, such as DE for Germany or FI for Finland. For a business account, add `--business`.

### 7. Log in to your bank

Your browser opens. Log in to your bank and agree. This is the second login.

### 8. Copy the address

At the end, your browser says it can't reach the page. That is normal, and you are almost done:

1. Click the address bar and copy the whole address. It starts with `https://localhost`.
2. Paste it into the terminal and press Enter.

Don't show this address to anyone, not even your agent.

When you see "Connected" and a list of your accounts, it worked. Now [tell your agent](README.md#get-started) (step 4 there) and ask your first question!

## Later

- **Renew access:** it normally lasts 90 days. Do steps 6 to 8 again.
- **Add another bank:** do step 4 and steps 6 to 8 for that bank.
- **Add a second computer:** do all the steps on that computer. It gets its own application.
- **Protect your Enable Banking account:** turn on "Multi-factor authentication" on your [profile page](https://enablebanking.com/cp/profile). Signing in then also needs a code from an app on your phone. You can't turn this off again.
- **Stop using it:** [remove everything](SECURITY.md#remove-everything).

## If something doesn't work

| What you see | What to do |
|---|---|
| "running scripts is disabled on this system" | Windows blocks the command in PowerShell. Open the **Command Prompt** and run it there |
| No email from Enable Banking | Look in your spam folder |
| You closed the terminal too early | Run `bank-cli-for-agents setup` again. It carries on with the same key |
| "did not accept this computer's application" | Check that you copied the right ID, and that your computer's clock is right. If both are fine, start again: at Enable Banking, click the three dots next to your application and choose **Remove**. Then run `bank-cli-for-agents setup --start-over` and do all the steps again. Take care to change the choice for the private key in step 3 |
| "not active yet" | Do step 4 |
| "No single bank in DE matches" | Use one of the names it shows, and check the country. Banks sometimes change their name |
| "does not list the right redirect address" | At Enable Banking, click the three dots next to your application and choose **Edit**. Add `https://localhost:8765/callback` and press **Save**. Then do steps 6 to 8 again |
| "That is not the address of this login" | The address is longer than what you can see. Click into it, select everything and copy it again |
| "The bank login was not accepted or took too long" | Do steps 6 to 8 again, and paste the address right away |
| "None of these accounts are linked", or an account is missing | Link it in step 4, then do steps 6 to 8 again |

Still stuck? [Ask us](https://github.com/sbroenne/bank-cli-for-agents/issues/new), but leave out names, account numbers and login addresses.

The names of buttons and fields are from December 2026. If something looks different now, please tell us.

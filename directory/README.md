# Directory submissions

Everything needed to list ordio in the Claude connector directory and the ChatGPT plugin directory. The submission forms, terms and sign-ins are done by a person.

| Item | Where |
|---|---|
| Claude listing answers, step by step | [anthropic.md](anthropic.md) |
| ChatGPT plugin source (listing, sign-in settings, skill, test cases, icons) | [openai/plugin/](openai/plugin) |
| ChatGPT plugin ZIP | `npm run build:plugin` |
| Setup and support page | https://getordio.com/connect/ |
| Server | `https://api.getordio.com/mcp` |

`tests/directory.test.ts` checks both listings against the published limits.

## The reviewer account

Reviewers sign in like any customer, so make a separate ordio account for them:

1. Sign up with an address you control and a password. Do not turn on two-step verification.
2. Keep the sample cafe that a new account starts with. The ChatGPT test cases use it (Vanilla Syrup, Whole Milk, the Cappuccino recipe, Opening the Bar).
3. A new account is a 30-day trial. Make sure it cannot lapse while a review is open.
4. Sign in once from a private window on another network. If an email code is asked for, a reviewer cannot get past it: turn off new-device verification for that account in Clerk first.
5. Never put real staff, customer or vendor records in it, and never put its password in this repo or the ZIP.

## Claude

1. On a paid Claude plan, add `https://api.getordio.com/mcp` as a custom connector, sign in, and run the tools. On a Team or Enterprise plan you need to be an Owner or have the Directory permission.
2. Go to [claude.ai/directory/manage](https://claude.ai/directory/manage) and fill in each step from [anthropic.md](anthropic.md).
3. Accept the seven acknowledgments and submit.
4. When it is approved, press **Publish**.

## ChatGPT

1. In the [OpenAI platform](https://platform.openai.com) settings, verify the business (or individual) identity. You need to be an Owner or have Apps Management write access, in a project with global data residency.
2. Record a short screen video of the five test cases in `openai/plugin/plugin.json` on ChatGPT web and mobile, and put it at a link reviewers can open.
3. Run `npm run build:plugin` and upload the ZIP at [platform.openai.com/plugins](https://platform.openai.com/plugins).
4. The portal shows a domain token. Set it as `OPENAI_APPS_CHALLENGE` for the `ordio-mcp` service in ordio-api's `docker-compose.prod.yml` and deploy. The token is public by design. Check that https://api.getordio.com/.well-known/openai-apps-challenge returns it, then press verify.
5. Scan tools, enter the reviewer account and the video link, accept the policy statements and submit.

After a change to tools or listing text: raise `version` in `openai/plugin/plugin.json`, rebuild the ZIP and upload it again.

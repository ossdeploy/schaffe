# API, command line and AI assistants

Everything you can do in Schaffe can also be done by a program, with the same rights you have. The web app itself uses the same API.

## Access tokens

A program signs in with an access token. `/access-tokens` (menu under your name) creates them, lists what acts in your name, and revokes it.

![Access tokens with the form to create one](../screenshots/access-tokens.png)

- A token is shown once. Keep it like a password.
- It may do what you may do, but not create or revoke tokens. If you lose a right, it loses it too, at the latest with your next sign-in.
- It ends on the date you choose, when you revoke it, or when you leave the company.

## API description

`/api/docs` describes every address. Choose **Data** at the top right for people, org units, talks, goals and so on; it shows what you may use, so sign in first.

```sh
curl -H "Authorization: Bearer $SCHAFFE_TOKEN" "https://schaffe.example.com/api/rest/people?status=eq.active&limit=5"
```

## Command line

```sh
npx @ossdeploy/schaffe login https://schaffe.example.com
npx @ossdeploy/schaffe list people status=active --limit 5
npx @ossdeploy/schaffe help
```

`login` prints a link and a code. Open the link, compare the code, and allow it:

![Page that asks whether the command line may use Schaffe](../screenshots/connect.png)

In scripts and pipelines, set `SCHAFFE_URL` and `SCHAFFE_TOKEN` instead.

## AI assistants (MCP)

Assistants that speak MCP connect to `/mcp`. In Claude Code:

```sh
claude mcp add --transport http schaffe https://schaffe.example.com/mcp
```

The assistant opens the browser. Sign in as usual, with your company account, and allow it. An assistant may **only read**, and only what you may see.

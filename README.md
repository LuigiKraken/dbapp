# dbapp

A [Logseq](https://logseq.com) DB graph's JS views in a browser window of their own, with buttons
that run only the commands you allow.

A view is a JavaScript file, written as for the
[JSView plugin](https://github.com/KiraGreifeneder/logseq-jsview): the body of an async function
that gets `logseq`, `jsv` and `debug` and returns HTML. A record in the graph names it: a tag marks
the record as a view, a property gives the file's path. dbapp lists those records and runs the one
in the address (`#<view title>`).

It is one Python script (standard library only) and one page. It reads the graph straight from the
graph server that the `logseq` command runs, read-only. It changes nothing except through the
actions in your `actions.toml`, and each argument is checked against its kind before the command runs
without a shell.

## Needs

- Python 3.11 or later
- the `logseq` command (Logseq 2.x, DB graphs), and a graph it can open
- `xdg-open` for `dbapp open` and the example actions
- systemd (user) to run it as a service; optional

## Install

With `<url>` this repository's URL:

```sh
git clone --branch v0.1.0 <url> ~/.local/opt/dbapp
ln -s ~/.local/opt/dbapp/dbapp ~/.local/bin/dbapp
mkdir -p ~/.config/dbapp ~/.config/systemd/user
cp ~/.local/opt/dbapp/config.example.toml ~/.config/dbapp/config.toml     # then set graph and [files]
cp ~/.local/opt/dbapp/actions.example.toml ~/.config/dbapp/actions.toml
ln -s ~/.local/opt/dbapp/dbapp.service ~/.config/systemd/user/dbapp.service
systemctl --user daemon-reload && systemctl --user enable --now dbapp
dbapp open
```

`dbapp open` opens the window and signs it in: it passes a one-time code (used up at once, lapses
after 60 s), and the server answers with the token as a cookie. `dbapp new-token` makes a new
token; every window must then sign in again.

Update: `git -C ~/.local/opt/dbapp fetch --tags && git -C ~/.local/opt/dbapp checkout <tag>`, then
`systemctl --user restart dbapp`. Remove: `systemctl --user disable --now dbapp`, delete the two
links, `~/.local/opt/dbapp`, `~/.config/dbapp` and `~/.local/state/dbapp`.

## In a view

What app.js stands in for, of Logseq's plugin API:

| Call | Here |
|---|---|
| `logseq.DB.datascriptQuery(q, ...inputs)` | a read-only query to the graph server; inputs are numbers and strings |
| `logseq.App.pushState('page', {name})` | another view in this window; any other page opens in Logseq (action `open-page`) |
| `logseq.Editor.getCurrentPage()` | the view shown |
| `logseq.UI.showMsg(text, kind)` | a short message at the bottom |
| `logseq.provideStyle({key, style})` | a `<style>` in the page |
| `jsv.registerFunction(name, fn)` | handlers for `data-on-<event>` attributes in the view |

Only here: `dbapp.action(name, args, {redraw})` runs an action and then shows the view again
(`redraw: false`: the view redraws itself). It resolves to `{ok, out, err}` and rejects with the
refusal or the command's error. `dbapp.refreshViews()` reads the list of views again.
`dbapp.inApp` is true, so a view can tell it is not inside Logseq.

A view imports other files by their Logseq address,
`import('lsp://logseq.com/external//<absolute path>')`; dbapp serves them from `/files/`, if they lie
under `[files] root` and in a folder of `allow`.

## Security

- It listens on 127.0.0.1 only and answers only requests for its host name and port.
- Every request needs the token cookie (`HttpOnly`, `SameSite=Strict`); writes also need the
  header `X-Dbapp: 1` and, if sent, the right `Origin`.
- A strict Content-Security-Policy: the page loads nothing from outside.
- Queries go to the graph server as Datalog; nothing is written through them.
- Actions are fixed command lines; only the checked arguments are filled in.

Limits of the argument checks, to keep in mind when you write an action:

- `text` and `urltext` may start with `-`. Put them inside one argument (`--content={text}`,
  `logseq://...?page={page}`), never as an argument of their own, or a value becomes an option.
- `homepath` refuses only files with an execute bit and a list of launch endings (`LAUNCH` in
  `dbapp`). Handing one to `xdg-open` opens it in whatever program your desktop chooses, and
  that may run a script (a `.py`, for one). Allow `open-file` only if that is acceptable.

Not checked: the views themselves. They run with the page's rights and can call every action you
allow, so keep `actions.toml` to what you would click yourself.

## Licence

MIT, see [LICENSE](LICENSE).

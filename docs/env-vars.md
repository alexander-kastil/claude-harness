# Environment variables

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="settings.md">← Back to Settings</a></td>
<td align="center"></td>
<td align="right"><a href="permissions.md">→ Next: Permissions</a></td>
</tr>
</table>

The Environment variables page edits the `env` block of your global `settings.json` (`~/.claude/settings.json`). It lists every variable Claude Code [documents](https://code.claude.com/docs/en/env-vars), with its purpose, beside the ones your file and your environment set, so you can find a variable without knowing its name first.

![The Environment variables page](images/env-vars.png)

## Where to open it

In the sidebar, open **Settings**, then **Environment variables**. The `env` row of the [settings form](settings.md#the-settings-form) links here too.

## What you see

The path of your `settings.json` heads the page, tagged **on disk** or **not created yet**. Below it, the variables sit in two sections:

| Section | What it lists |
| --- | --- |
| **Set** | The variables your `settings.json` sets, and the documented ones the environment VS Code started with sets |
| **Documented** | Every other variable Claude Code documents |

Type in **Search variables** to narrow them by name or purpose, and turn on **Only set** to hide the **Documented** section.

A value that comes from the environment shows below the variable, marked **VS Code environment**. It is read only: the page writes `settings.json`, not your environment. When `settings.json` sets the same variable, its value is the one Claude Code uses, and the page says the environment's value is replaced. The environment shown is the one VS Code was started with; a `claude` you start from another terminal may see a different one.

The page leaves out the variables Claude Code sets itself in the processes it starts, such as `CLAUDE_CODE_SESSION_ID`.

The book button in the page head opens the [environment variables](https://code.claude.com/docs/en/env-vars) page of the official documentation in your browser.

## Change a variable

| Action | How |
| --- | --- |
| Give a variable a value | Type it in the variable's field and press Enter, or leave the field |
| Change a value | Edit the field and press Enter, or leave the field |
| Remove a variable | Press **Remove** at the right of its name, or empty its field |
| Add a variable that is not documented | Type its name and value in the fields at the top of the page and press **Add** |

Each change writes that one variable into the `env` block. Comments, the order of the keys and the line endings of the file stay as they are. The first change creates the file when it does not exist, and removing the last variable removes the `env` block. A name needs letters, digits and `_` only, and cannot start with a digit; any other name shows an error and the file stays unchanged. A change made to the file elsewhere shows on the page at once.

## Tags

| Tag | Meaning |
| --- | --- |
| **secret** | Its name says it holds a key, a token or a password. Its value stays masked until you press **Show**. |
| **launch only** | Claude Code ignores it in every settings file and reads it only from the environment that launches Claude Code. The page offers no field for it. |
| **no effect** | A launch-only variable your `settings.json` sets anyway. Remove it and set it where you launch Claude Code. |
| **deprecated** | The documentation says it was removed, is deprecated or has no effect. The page offers no field for it, but you can remove it. |
| **not documented** | Claude Code does not document it; a tool you run may still read it. |

## Where the list comes from

The list of documented variables comes with the extension and is updated with each release; the page never downloads it. It is built from Claude Code's [environment variables](https://code.claude.com/docs/en/env-vars) page by `scripts/env-vars-catalog.mjs`.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="settings.md">← Back to Settings</a></td>
<td align="center"><a href="#environment-variables">↑ Back to top</a></td>
<td align="right"><a href="permissions.md">→ Next: Permissions</a></td>
</tr>
</table>

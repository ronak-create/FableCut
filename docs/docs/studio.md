### Open Studio

1. Go to [studio.fablecut.space](https://studio.fablecut.space) in Chrome, Edge, Brave or Arc. (In Firefox or Safari, see [Firefox and Safari](#firefox-and-safari) instead.)
2. Click **New project** and pick where to save it, or **Open a folder** that already has your footage.
3. When the browser asks to let Studio read and save in that folder, choose **Allow on every visit**.

On your first visit, a welcome window offers **Connect your agent**, which opens the Agent page, or **Just look around** (Esc also closes it). It shows once per browser.

Studio opens the folder in the editor. Clips are read from the folder where they are, and the files are never uploaded. Your edits are saved to `project.json` in the same folder. Projects you have opened before are listed on the home page; opening one again only asks for the browser's permission.

To try Studio without your own footage, pick a demo under **Try a demo project** on the home page: **Podcast clips** (a three-minute talk to cut into short clips) or **Skate reel** (six skate clips, a music track and a first cut). No folder to pick: each is kept in the browser's own storage. It opens as you left it next time; exports from it download. Removing its card removes it, and its button brings a fresh copy back.

### Firefox and Safari

Firefox and Safari can't open folders on your disk, so there Studio keeps projects in the browser's own storage instead:

- **New project** starts an empty one; add clips with the editor's Import button or drop them onto the bin. They are copied into the browser's storage.
- **Import a folder** copies a folder of clips, or a FableCut project folder with its `project.json`, into a new project.
- Exports download to your computer instead of landing in `exports/`.
- **Download** on a project's card saves the whole project as a `.zip`: clips, `project.json`, versions and exports. **Open a .zip** opens it in Studio on another device (see [Send a project to another device](#send-a-project-to-another-device)). Unzipped, it also opens locally with `FABLECUT_DATA_DIR=<folder> npx -y fablecut`.
- **Delete** (click twice) removes a project and its clips from the browser. The home page shows how much of the browser's storage the projects use.

The files are still never uploaded, and agents connect the same way. Browser storage holds a copy of each clip, and the browser may clear it when the disk runs low, so download projects you want to keep. Chrome, Edge, Brave and Arc open real folders and need none of this.

### On a phone or tablet

Studio opens in a phone or tablet browser too, with the editor arranged for it and worked by touch (see [On a phone or tablet](../phone/)). There it keeps projects in the browser's own storage:

- **New project** opens an empty one straight away. **Add clips** takes several videos, photos or songs from the device and lays them on the timeline one after the other.
- A clip that can't be used is named with the reason, such as a HEIC photo, a video format the browser can't play, or no room left.
- When an export is done, **Share or save** hands the video to the device's share sheet, where it has one, and **Download** saves it. Keep the page open while it exports.
- If the system closes the tab while you are in another app, the project opens again where you were.
- In a browser with a folder picker, **Use folders instead** works with folders on the device.

### Send a project to another device

**Download** on a project's card saves it as a `.zip`. **Open a .zip** on the Projects page opens one, on another computer, a phone or a friend's device, and Studio unpacks it for you.

- In Chrome, Edge, Brave and Arc, Studio first says what is in the zip, then **Choose where to save…** unpacks it into a new folder there. Elsewhere, and on a phone or tablet, it goes into the browser's own storage.
- From a folder, the zip holds the project: `project.json`, the clips it uses, versions, transcripts and saved presets and templates, not the folder's other files. Opening a zip leaves exports out.
- On a phone or tablet, the zip comes up in a sheet: **Download** saves it, and **Share** hands it to the share sheet where the browser takes a `.zip`. Android's browsers don't, so there you download it and attach it as a document (in WhatsApp, attach → Document).
- Each copy is a project of its own, and edits don't sync. To send it back, download it again.
- A zip of clips with no `project.json` opens as a new project with the clips in the bin. Zips made by other tools work too.

### The project folder

A Studio project is a plain folder with the same layout as a local FableCut data folder:

| Path | What it holds |
|---|---|
| `project.json` | The timeline: canvas, tracks, clips, media list |
| `media/` | Clips you import from outside the folder |
| `exports/` | Your renders |
| `history/` | Saved versions of the project |

Clips already in the folder are used where they are, and new files you drop into it show up in the media bin. The same folder opens in the local editor too: `FABLECUT_DATA_DIR=<folder> npx -y fablecut`.

**+ URL** in the editor, and an agent's `fablecut_import_media`, download an `https://` file into `media/`. Your browser does the download, so the site has to let other sites fetch the file. If it doesn't, download the file yourself and drop it into the project folder (in Firefox and Safari, which have no project folder on disk, use the editor's Import button or drop it onto the bin). Plain `http://` links, local and private addresses and remote SVG files are refused. An agent can't read a path on your computer, but it can add a file you dropped into the project folder by its name.

### Map

**Map** in Studio's sidebar shows every project on the Projects page as a tree: folders on your disk, and projects in the browser's own storage (Firefox, Safari, the demo project):

- **Sequences** with their size, clip count and length (the open one is marked), and the compositions each one places.
- **Compositions**, each with where it is used, including inside other compositions.
- **Bin**: the bin's folders, nested, with their clips.
- **Collections** and **Exports** (the files in `exports/`).
- **Versions**: the saved versions as a line, newest first. Autosaves, versions you named, the copy made before an agent's first edit and restores each have their own color, and a final version has a star.

The Map reads each project's `project.json`, `history/` and `exports/` from its folder, which is the folder on your disk or, for a browser-storage project, its folder in that storage. It writes nothing and sends nothing. To go back to a version, open the project and use **Versions** in the editor. If Chrome has paused access to a folder, the Map shows **Allow to look inside** for it.

### Connect an agent

The home page shows **Connect your agent** until one connects; it is also under **Agent** in Studio's sidebar and behind the **Agent** button in the editor. The Agent page gives numbered steps for each agent. Pick yours; **Copy setup** copies everything it needs, with your connection link in it. The last step turns green when the agent connects (ask it "Check FableCut status"), and a **Not connecting?** list sits under it. In the editor, the dot on the **Agent** button shows the state (green connected, amber waiting, grey off or paused), and while no agent is connected a notice under it offers **Connect your agent**.

- **Claude Code:** `claude mcp add --transport http fablecut-studio <your link>`
- **claude.ai:** Settings, Connectors, **Add custom connector**, then paste the link.
- **Cursor:** **Add to Cursor** adds it in one click, or paste the copied setup into `~/.cursor/mcp.json`.
- **opencode:** paste the copied setup into `opencode.json`.
- **ChatGPT:** **Plugins**, **+**, **Add custom MCP server**: paste the link, choose **No authentication**, accept the warning and click **Create as a plugin**. Which ChatGPT plans can add one is up to OpenAI ([their help article](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt)).
- **Gemini CLI, Codex, VS Code and Windsurf:** follow the steps for each on the Agent page.
- **Other:** any client with remote (Streamable HTTP) MCP servers; add the same link, with no key or login.

Once an agent connects, Studio suggests a few things to ask it: for clips from a talk (clip it, clean it up, best moment, export the clips) or for a reel (make a reel, give it a look, tighten it, export it); **Copy** puts one on your clipboard to paste into the agent's chat.

The agent's tools run in your Studio tab, so keep it open while the agent works. Its edit commands, and any frames or transcripts it asks for, pass through Studio's relay (see below). If the agent calls while no project is open, Studio asks you to open one and the call carries on once you do. Every edit shows up live in the editor, and the Agent panel lists each call. You can keep editing while it works: an edit of yours that meets one of its changes is merged with it, yours wins where you both changed the same thing, and its change to the timeline is one undo step of its own (see [Editing at the same time](../#editing-at-the-same-time) for the exceptions).

The link stays the same for every project in that browser. Anyone who has it can edit the project you have open, so keep it private. **New link** replaces it and cuts off every agent holding the old one; **Pause agent** stops calls until you resume.

### What passes through the server

The connection link points at a small relay on studio.fablecut.space. It forwards the agent's tool calls to your tab and the results back to the agent. Your clip files never go through it. What does: the edit commands, the project text and transcripts the agent reads, and the frames or scope readings the agent asks for with `fablecut_frame` and `fablecut_scopes`. What the agent reads (project text, frames, transcripts) goes to your own AI provider, under that provider's terms.

If the connection drops before an answer can be sent, the relay keeps up to 10 answers, each cut to 600 characters, and deletes them on the agent's next call or after 30 minutes, whichever comes first. Answers to read-only calls (status, get_project, docs, frame, scopes, encode_profiles) are never kept, so frames are never stored. Transcribe and captions answers can be kept, so transcript text can be held for up to 30 minutes.

For usage numbers, the relay logs each call: which tool, whether it worked, how long it took and, when it failed, what kind of error it was (a fixed category such as "file not found" or "invalid arguments", never the message), plus your country and a one-way hash of your IP address. The page also reports a few things you do in it, by name only: a project opened (a folder, browser storage or a demo), media imported, an export finished, an agent setup or a starter prompt copied, and, once per browser session, where the visit came from: a channel such as reddit, taken from a `?ref=` tag on the link or, without one, from the site that linked to Studio. It never logs the arguments, results, file or project names, or frames.

### Exports

Studio renders in the browser and encodes an `.mp4` with H.264 video and AAC audio (Opus in Firefox, which has no AAC encoder). In Chrome, Edge, Brave and Arc it is saved to the project's `exports/` folder; in Firefox and Safari it downloads. Encoding profiles set the bitrate. Delivery presets and batch outputs work too, with the browser's encoders: H.264, HEVC, VP9 and AV1 where the browser has them. ProRes, DNxHR, FFV1, PCM and 10-bit need ffmpeg, so Studio swaps in the closest browser format and says so. Exports match the local editor's output frame for frame and in loudness.

### Studio or the local install

| | Studio | Local (`npx -y fablecut`) |
|---|---|---|
| Install | None | Node 22+, optional ffmpeg |
| Browser | Chrome, Edge, Brave, Arc; Firefox and Safari keep projects in the browser | Any Chromium browser |
| Your media | Stays in the folder you pick (Firefox and Safari: copied into browser storage) | Stays in `~/FableCut` |
| Agents | Claude Code, claude.ai, Cursor, opencode, ChatGPT and any MCP client, by link | Any MCP client on the same machine |
| Export | `.mp4` in the browser (H.264, HEVC, VP9, AV1) | Adds ProRes, DNxHR, FFV1 and other ffmpeg profiles |
| Not in Studio yet | Reading a file by its path on your computer, reference analysis, noise reduction | |

### When Chrome pauses access

Chrome can pause a site's access to a folder when its tab sits in the background. Studio then shows **Resume access** at the top of the tab; click it and carry on. An agent's call waits for that click for about 40 seconds, then tells the agent to ask you for it. Choosing **Allow on every visit** when Chrome first asks stops it happening.

### If something isn't working

If Studio won't load, or the agent panel says **Relay offline** for more than a minute, check [status.fablecut.space](https://status.fablecut.space). It checks the editor and the agent connection every hour and lists any recent outages.

Something else wrong, or a question? Ask on the **[FableCut Discord](https://discord.gg/EFMQH7d6Tv)**, or email **[support@fablecut.space](mailto:support@fablecut.space)**. Say which browser and version you use, and what you did just before it went wrong.

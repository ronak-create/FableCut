# Sound FX

FableCut ships a **starter set** of 30 sound effects in `starter/`: whooshes,
swooshes, impacts, risers, downlifters, pops, clicks, a ding and a chime, a
camera shutter, a typewriter, glitches, a swipe and a heartbeat. They are made
from nothing but arithmetic (filtered noise, swept tones, envelopes) by
`scripts/make-sfx.js` in the repo, so they carry no one else's licence: use
them in any video, commercial or not, with no credit needed (MIT, like the rest
of FableCut).

| file | sound |
| --- | --- |
| `whoosh-short` · `whoosh-long` · `whoosh-low` · `whoosh-high` · `whoosh-double` | air passing left to right; for cuts, slides and text flying in |
| `swoosh-fast` · `swoosh-airy` · `swipe` | quicker, lighter passes; for UI moves and quick transitions |
| `impact-boom` · `impact-hit` · `impact-punch` · `impact-thud` | hits, from a deep boom with a tail to a short thud |
| `riser-short` · `riser-long` · `riser-tension` | build-ups into a drop or a reveal |
| `downlifter` · `downlifter-boom` | the fall after a drop; the second lands on a boom |
| `pop-low` · `pop-mid` · `pop-high` | bubbles for stickers, captions and text popping in |
| `click-soft` · `click-tick` · `click-button` | UI clicks and taps |
| `ding` · `chime-two-tone` | a bell; a two-note notification |
| `camera-shutter` · `typewriter` · `glitch-short` · `glitch-stutter` · `heartbeat` | the rest |

Every file peaks at about −1 dBFS (between −1.4 and −0.95, never over), so set each clip's level in the edit.

**Add your own:** drop `.mp3` / `.wav` / `.ogg` / `.m4a` files in this folder
(subfolders are fine) and they appear in the editor's **SFX** tab at once. The
tab also searches openly licensed sound effects online. Free sources:

- **freesound.org**: filter by the CC0 licence for no-strings sounds
- **pixabay.com/sound-effects**: free for use in your projects
- **mixkit.co/free-sound-effects**: free for use in your projects

Updating FableCut never overwrites a file you put here.

# Winter GenJam 2026

[itch.io rules](https://itch.io/jam/wintergenjam2026) · [Hypolayer entry](https://git.hypolayer.com/jams/winter-genjam-2026)

Theme **snowball**, revealed at opening on December 19 at 05:00 UTC (12:00 UTC+7).
Use the earlier itch.io deadline of December 24 at 15:00 UTC (22:00 UTC+7), after 130 hours.
AI is allowed. Browser hosting is required. Explain any indirect theme connection.
No specific team size, asset restrictions, rating obligation or upload lock stated on the overview.
Keep asset licenses and credits. Reserve the last few hours for testing and submission.

## Local development

Use Node 24 and npm ci on a fresh clone. Run npm run dev to develop.
The five-tap snowball is an input demo. Replace it with the game.
Run npm run build to produce and verify wintergenjam.zip, then npm run preview.
Test keyboard, touch, reset and iframe loading on itch.io before submitting the HTML game.

## Prize workflow

Use Pylon for every commit so the project conversation accompanies the entry.
Run pylon status, pylon add <files>, pylon commit -m "Describe the change".
Check the record and remote visibility before pylon push -u origin main.
Avoid secrets in project chats. Review what will be visible before entering the jam.
Confirm enrollment on both sites and submit before the itch.io cutoff.

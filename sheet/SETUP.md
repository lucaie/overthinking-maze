# Collecting data in a Google Sheet (about 5 minutes)

1. Go to **sheets.new** to make a new Google Sheet. Name it e.g. *overthinking-maze data*.
2. In the sheet: **Extensions → Apps Script**. Delete the code there, paste everything from `receiver.gs`, and click **Save** (💾).
3. Click **Deploy → New deployment**. Click the gear ⚙️ next to "Select type" and choose **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy**.
4. Google asks you to authorise. Choose your account. If it says *"Google hasn't verified this app"*, click **Advanced → Go to … (unsafe)**. It's your own script, so this is expected.
5. Copy the **Web app URL** (it ends in `/exec`) and put it in `task/config.js`:
   ```js
   submitUrl: 'https://script.google.com/macros/s/…/exec',
   ```
6. Check it: open the URL in a browser. It should say *"gold-mine receiver is running"*. Adding `?top=10` to the URL should show `{"top":[]}`. Then play the real game once and check that rows appear in the **data** tab and your score in the **leaderboard** tab.

**Tabs:** `data` = one row per round (the analysis data). `leaderboard` = one row per game (gold, first game on the device or not, optional miner name).

**Downloading:** open the `data` tab → File → Download → Comma-separated values (.csv), save into `data/`.

**Notes**
- Each finished round is sent as it happens. If a player closes the tab halfway, the rounds they finished are still saved.
- The URL sits in the public code on GitHub, so in principle anyone could find it and send junk rows. Fine for a class pilot; rows from unknown player codes can be dropped in the analysis.
- If you edit `receiver.gs` later, use **Deploy → Manage deployments → Edit → New version**, otherwise the old code keeps running.

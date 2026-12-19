# Windows install test

A full run on a real Windows 10 or 11 PC before a release with Windows changes is announced. Use an account
that has never had the game installed. Note anything confusing, not only what breaks: a message you didn't
understand, a prompt you weren't sure about, a step that took longer than it said.

To test a branch before it is released, use this line in step 1 instead (replace BRANCH):

```powershell
$env:COMMANDER_REF="BRANCH"; irm https://raw.githubusercontent.com/garchangel/mtg-local/BRANCH/scripts/install.ps1 | iex
```

Step 9 then needs a new change pushed to that branch.

1. Press Start, type PowerShell, open it. Paste the install line from the README and press Enter.
2. Answer the questions. When Windows asks for permission to install Node.js and Git, say Yes.
   Note: did it say what each install was for before asking?
3. Wait for setup to finish (card data takes a few minutes). Note roughly how long.
4. Check there is an "MTG Commander" icon on the Desktop.
5. Double-click it. A window opens, then the browser opens on the game.
6. Start a game against AI opponents with one of the starter decks and play a few turns.
7. Close the game's window (the black one). Reload the browser tab: it should say the page can't be reached.
   (Ctrl+C in that window also stops it; Windows then asks "Terminate batch job (Y/N)?": either answer is fine.)
8. Double-click the icon again. The game starts without reinstalling anything.
9. After a new change is pushed to GitHub, double-click the icon. It lists the change and asks
   "Update now? [Y/n]". Press Enter. The game starts on the new version.
10. Run the install line from step 1 again. It should find everything already installed and not download the
    game a second time.

Report: which steps passed, anything confusing (with the exact wording on screen), and the Windows version
(Start, type "winver").

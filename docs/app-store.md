# Casino Simulator: App Store submission

The iPhone app (`ios/App`, made with Capacitor) is a native shell around the live site,
https://mini-casino.boyletb8.workers.dev. Sign-in, the server wallet, friends' tables and
account deletion all run on that site, so **the site must be live with the latest code before
you submit**. Web changes go live without App Review; only native changes need a new build.

## Already done in the project

- Name: **Casino Simulator** everywhere players see it (title screen signs, home marquee,
  welcome card, pages). The server and storage keys keep their old internal names.
- Xcode: bundle id `com.tboyle18.casinosimulator`, version 1.0 (1), iPhone only, portrait only,
  iOS 15+.
- App icon: the smug chip (1024 px, no alpha), plus three alternate icons (the dealer, table
  flip, Sharky) picked in Settings → App icon, and a dark launch screen with the gold spade.
  Regenerate them all with `node scripts/make-icons.mjs`.
- Signing: team W4D45NWG79, automatic. The bundle id is registered and the App Store Connect
  record exists (Casino Simulator, SKU `casinosimulator`).
- `PrivacyInfo.xcprivacy`: no tracking; collects name, email, user ID and gameplay data,
  linked to the user, for app functionality only.
- `ITSAppUsesNonExemptEncryption = NO`: no export-compliance questions.
- `WKAppBoundDomains` holds the site's domain, so the game's files (including the 3D code)
  are cached on the phone after the first launch.
- Native haptics: the Taptic Engine buzzes where the web version vibrates.
- If the site can't load, a local "You're offline" page offers Try again.
- Account deletion is in the app: Profile, then Delete account. It removes the sign-in, wallet,
  stats and saves on the server.
- Pages: /privacy.html, /terms.html and the new /support.html.

## Your steps

1. **Push the site** so the live server has this version.
2. **Apple Developer Program** ($99/year), if you're not enrolled yet.
3. **Open the project**: `npm run ios:open`. In Signing & Capabilities, pick your Team.
   Change the bundle id now if you want a different one; it can't change after release.
4. **App Store Connect → New App**:
   - Name: "Casino Simulator". If it's taken, try something like "Casino Simulator 3D".
   - Primary category: Games → Casino. Secondary: Games → Card.
   - Privacy Policy URL: https://mini-casino.boyletb8.workers.dev/privacy.html
   - Support URL: https://mini-casino.boyletb8.workers.dev/support.html
5. **Age rating**: answer "Frequent/Intense" for Simulated Gambling. That makes it 18+, which
   matches the in-app age check. No real-money gambling, no purchases, no contests.
   Also answer "Infrequent/Mild" for Alcohol, Tobacco, or Drug Use or References: the bar
   serves joke drinks (Battery Acid, Liquid Regret) and candy cigarettes, bought with play money.
   And "Infrequent/Mild" for Cartoon or Fantasy Violence: you can flip a table when you rage.
6. **App Privacy** questions (match the privacy manifest):
   - Data collected: Name, Email Address, User ID, Gameplay Content.
   - All linked to the user, used for App Functionality only, and none used for tracking.
7. **Screenshots**: 6.9" iPhone, 1320 × 2868. The iPhone 17 Pro Max simulator gives this size
   (File → Save Screen). Show the title screen, the floor, a lobby, blackjack and roulette.
8. **Review notes** (paste in): "Free casino-style game with play money only. No real money,
   no purchases, no cash-out. Tap Play, confirm 18+, then 'Play as a guest' to play without an
   account. Account deletion: Profile → Delete account."
9. **Archive and upload**: in Xcode, choose "Any iOS Device", then Product → Archive → Distribute
   App → App Store Connect. Or from the terminal (no iPhone needs to be registered: the archive
   is unsigned and the export signs it for the App Store, bumping the build number itself):
   `xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination
   'generic/platform=iOS' -archivePath build/App.xcarchive CODE_SIGNING_ALLOWED=NO archive`, then
   `xcodebuild -exportArchive -archivePath build/App.xcarchive -exportOptionsPlist
   ExportOptions.plist -exportPath build/export -allowProvisioningUpdates` with an
   ExportOptions.plist of method `app-store-connect`, destination `upload`, team W4D45NWG79,
   signing automatic, manageAppVersionAndBuildNumber true.

## Review risks to know about

- **Guideline 4.2 (minimum functionality)**: Apple sometimes rejects apps that are mostly a
  website. In our favour: it's a full 3D game with native haptics and an offline screen.
  If it's rejected, the best next steps are push notifications for the daily $1,000 and
  Game Center leaderboards.
- **Guideline 5.3 (gaming and gambling)**: simulated gambling is allowed with play money
  that can't be bought or cashed out. Don't add chip purchases or real prizes without
  rethinking this.
- **The domain**: the app is tied to `mini-casino.boyletb8.workers.dev`. If you move to a
  custom domain, update `server.url` in `capacitor.config.json` and `WKAppBoundDomains` in
  `ios/App/App/Info.plist`, then send a new build.

## Day-to-day

- Web changes: push as usual; the app picks them up on next launch.
- Native changes (config, icons, plugins): `npm run ios:sync`, then archive a new build.

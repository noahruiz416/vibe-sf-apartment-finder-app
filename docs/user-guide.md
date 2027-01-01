# Using Vibe

[Run the web app](../README.md#quick-start) · [Install on iPhone](#iphone-app) · [Import a listing](#facebook-reddit-and-zillow) · [Set up alerts](#email-alerts)

## Search for a home

For a one-bedroom near BART, open **Filters**. Select one bedroom, set the maximum rent to $3,200 and choose **Within ½ mile** under BART. Close the panel to see the results.

The active filters appear below the sort menu. On a phone, swipe across the row to see the rest. Remove the BART limit to see how much it narrows your options. **Reset** clears all filters while preserving the text search, sort order and view.

- If the minimum rent is higher than the maximum, use **Swap limits**. Vibe swaps the two amounts and leaves your other filters alone.
- **Sub-neighborhoods** splits a neighborhood into smaller areas. Under Nob Hill, for example, you can choose Lower Nob Hill, or Nob Hill for the upper part. If you choose an area, it replaces its whole neighborhood. The list shows only areas that have homes now.
- To leave places out, open **Neighborhoods** or **Sub-neighborhoods** and choose **Exclude**. Then tap the ones you don't want. You can combine both, such as the Mission without one of its areas. Homes whose exact place is unknown stay in the list.
- **Safety score** on the map colors each area from red (well below the city's average) through gray to blue (well above). Point at or tap an area to see its score. Move the slider to leave out the areas whose color is to its left. The same slider is in **Filters**. A home without an exact place gets the score of its neighborhood. Homes in places without a score are left out while the slider is on. Read [how the score works and where it comes from](pipeline.md#safety-score).
- **Data sources** shows only the sites you choose, or leaves sites out. If you exclude a site, a home stays when another site also has it.
- **Baths** counts the largest floor plan when a building offers several. Many posts don't give a number, and any choice except **Any** leaves those out.
- **My places** on the map, or **Add work or another place** in a listing, keeps up to eight places such as work, school or your hometown. Each home then shows how far it is and how long it takes by Muni, BART and Caltrain. The cards and the **Closest** and **Shortest commute** orders use the first place.
- **Nearby** in a listing counts parks, cafes, groceries and other places within a 10 minute walk.
- **New** shows homes that appeared in the last 24 hours. **Biggest drop** limits the list to homes with a recorded rent decrease. Choose **Show newest** if that leaves you with no results.
- **Saved** and **Hidden** ignore the filters on Homes. A text search still applies, so try **Clear search** if a place seems to be missing.

When a site fails to refresh, you may still see earlier listings. Check **Homes** for the source names and refresh details. You can still [add a listing by hand](#facebook-reddit-and-zillow).

## iPhone app

You'll need a Mac with [Xcode 27](https://apps.apple.com/app/xcode/id497799835) or later, Node.js 24 or later, and an iPhone running iOS 16 or later. Have a cable handy for the first install. Run these commands from the repository root on the Mac.

```sh
npm ci
npm run ios
npx cap open ios
```

Finish the installation in Xcode.

1. Select **App** in the left sidebar and open **Signing & Capabilities**.
2. Select your name under **Team**. A free Apple account is sufficient.
3. If Xcode reports that the bundle identifier is unavailable, replace `app.vibe.apartments` with an identifier of your own.
4. Connect the iPhone, select it at the top of the window, and press Run. The first build takes several minutes.
5. When prompted, enable Developer Mode on the iPhone under Settings > Privacy & Security. You may also need to trust your developer certificate under Settings > General > VPN & Device Management.

With a free Apple account, the app expires after seven days. Run it again from Xcode with the same bundle identifier to keep your saved listings. A paid account extends the signing period to a year.

The first search takes about a minute. Keep Vibe open until it finishes.

After pulling new code, run `npm ci` and `npm run ios`, then press Run in Xcode again.

## Web app

Follow the [web setup](../README.md#quick-start) and open [localhost:8000](http://localhost:8000). If that port is busy, add `VIBE_PORT=8001` to the `.env` file, which is in `.vibe-apartments/app` if you used the installer. Then open [localhost:8001](http://localhost:8001).

The server accepts connections only from this computer. Your iPhone keeps its own copy of listings and notes. Changes on one device don't sync to the other.

### Save, stop, update or remove Vibe

The installer puts everything in the `.vibe-apartments` folder of your home folder. Your data is in `data` inside it. A clone of the repository uses its own `data` folder.

- **Save:** Vibe saves each change as you make it. **Settings > Save progress** also makes a backup copy in `data/backups` and keeps the last five. The copies are on the same computer, so they don't help if you lose it. They can contain API keys and your mail password. If you turn off email alerts or delete an agent in Vibe, its password or key also goes from the backups.
- **Restore:** Stop Vibe, then copy the files from a backup folder into `data`.
- **Stop:** Choose **Settings > Stop Vibe** or type `vibe stop`. If a refresh is running, Vibe drops it and keeps the earlier listings.
- **Update:** Type `vibe update`. Vibe makes a backup copy, downloads the newest commit and checks that its files are exactly the ones in that commit. It shows a link to the commit. Then it builds the new version and swaps it in, so if the update fails, the old version stays. The check finds a damaged or changed download, but not harmful code that someone with access to the repository added. If `VIBE_DATA_DIR` points to a folder inside `app`, the update copies it to the new version. If your copy says "Unknown command", run the install line once more.
- **Try a branch:** Type `vibe update` and the name of the branch, such as `vibe update some-branch`. Only try branches from people you trust, because their code runs on your computer. To go back, type `vibe update`. If the branch is too old to know that command, run the install line.
- **Update a clone:** Run `npm run update`, or `npm run update some-branch`. This switches your clone to `main` or to that branch. It stops if you changed files or have commits that GitHub doesn't. Then restart Vibe with `npm start`.
- **Remove:** Type `vibe schedule off` if you set up daily updates, then `vibe stop`. Delete the `.vibe-apartments` folder. This also deletes your data.

## Daily updates

Use the refresh button beside the last update time to check for new posts. Vibe checks for a new day or a gap of six hours since the last refresh. On iPhone, open Vibe each day to refresh. You can turn on a reminder in **Settings**.

To refresh the desktop copy at 7 a.m. even when the app is closed, run this on macOS or Linux. Use a 24-hour time. This isn't available on Windows, but you can create a task in Task Scheduler that runs `vibe refresh`.

```sh
vibe schedule 07:00
```

In a clone, use `npm run schedule 07:00` instead.

macOS uses launchd and runs a missed job when the Mac wakes. Keep a clone outside Desktop, Documents and Downloads so the background job can read it. Linux uses cron. Look in `data/refresh.log` for output. To stop the job, run `vibe schedule off` or `npm run schedule off`.

## Price history

Open a home to see when Vibe first found it, which rents it observed and when each site removed the post. **Biggest drop** puts the largest decreases first.

**Trends** shows the median asking rent by home size and day, along with changes to your saved homes. It only includes days when Vibe collected listings. [Daily updates](#daily-updates) help fill in the chart.

Vibe converts nightly and weekly prices to monthly amounts and displays the original rate on the listing. Stays under four weeks carry a **Short stay** label. **Lowest price** puts short stays and likely scams last.

## Scam detection

Sort by **Most suspicious** to review questionable posts first. **Hide likely scams** excludes scores of 50% or higher. Treat the score as a screening aid. Vibe can't verify who owns a home or has the right to rent it. See the home and verify the person offering it before paying.

Open the listing to see what raised its score. A low rent can stand out against nearby listings or other units in the same building. Other warning signs include reused ad text, missing photos, an open posting site or a request to wire money.

### How reviews affect the score

Choose **Legitimate** or **Scam** when you know the outcome. A scam review moves the listing to **Hidden**. Other unusually cheap ads that copy its text may receive a higher score.

The classifier runs on your device. It starts with hand-set weights for a logistic regression and uses them as a Gaussian prior when it learns from reviews. It typically takes about six similar reviews to shift a score. Craigslist flags and author deletions count less than your own reviews (weight 0.3), since people flag spam as well as fraud.

**Settings** compares the initial and trained classifiers on up to 100 labeled listings. For the trained score, each listing is held out in turn. The percentages haven't been calibrated on an independent sample.

## Rent control and building records

For addresses it can match, Vibe shows the year built, unit count and open housing violations from city records. **Likely rent-controlled** selects buildings with at least two units built before 1979. These records exclude houses and condominiums. A missing address can also hide a qualifying home. Confirm the rules for the specific unit before relying on the filter.

## Sharing

Open a home and choose Share, or choose **Share** in **Saved** to send several. Recipients get the rent, size, address and original link. They can open the links without Vibe. Notes stay private unless you include them.

On iPhone, choose a destination in the share sheet. On the web, copy the details or send them by email.

## Email alerts

The web app can email you about new listings and price drops. A home must match your filters, cost no more than the typical rent for its size and area, and have a [scam score](#scam-detection) below 50%. The city's income-restricted homes don't have to pass the rent check. For saved homes, you'll also hear about price changes, removals and relistings regardless of your search.

1. Set your filters.
2. Enable 2-Step Verification and create a [Google app password](https://myaccount.google.com/apppasswords).
3. Enter your Gmail address and app password in **Settings**. Check your inbox for the test message.

Vibe checks after each refresh. Keep the computer on and run Vibe or [schedule a daily refresh](#daily-updates). The iPhone app doesn't send email.

**Also send to** adds up to five recipients. Mail comes from your account. For another mail provider, set `VIBE_SMTP_URL` in `.env`. An address with `smtp:` must offer encryption (STARTTLS), unless the server is on this computer. Vibe stores mail credentials unencrypted on this computer. Keep your data folder and `.env` private.

## Agents

The **Ask** page sends listing details and your notes to each configured agent. It also sends the names of your places with the travel times. Read [what gets sent](agents.md) before connecting a service.

## Sources

| Source | Listings |
| --- | --- |
| Craigslist | Apartments, sublets and rooms |
| 21 local property managers | Vacancy pages hosted by AppFolio |
| RentSFNow | Apartments from one of the city's largest landlords |
| Rent.com | Primarily larger buildings |
| Apartment List | Primarily larger buildings |
| Rentable | Apartments and rooms |
| AvalonBay | AvalonBay and Equity Residential buildings |
| Roomies | Rooms (iPhone app only, because the site refuses requests from the web app) |
| SpareRoom | Rooms, without exact locations |
| DAHLIA | The city's income-restricted rentals |
| RentCast | Additional listings (optional, web app only, requires a free API key) |

The [data pipeline guide](pipeline.md) describes how these listings are processed.

### Facebook, Reddit and Zillow

These sites do not permit automated collection of their listings. The same applies to Apartments.com, HotPads, Trulia, Redfin, Realtor.com, Homes.com, RentCafe and Zumper. Vibe does not attempt to circumvent these restrictions. Listings from these sites can be added manually:

1. Press **+** beside the settings icon. The dialog contains links that open Facebook, Reddit and Zillow with your rent and bedroom preferences applied.
2. Copy the link to a post, and its text if possible, and paste both into the dialog.
3. Review the rent, size and location that Vibe has read from the text, correct any errors, and save.

Saving opens **Saved** and clears your text search so the new listing is visible.

On a computer, a bookmark can replace the copying. Create a bookmark with the following address, then select the text of a listing and open the bookmark:

```
javascript:void open('http://localhost:8000/?add='+encodeURIComponent([location.href,document.title,getSelection()].join('\n')))
```

On an iPhone, create a shortcut in the Shortcuts app:

1. Enable **Show in Share Sheet** and allow the shortcut to receive URLs and text.
2. Add the **URL Encode** action, with Shortcut Input as its input.
3. Add the **Open URLs** action with `vibe://add?text=` followed by the URL Encoded Text.

Choose the shortcut from the Share menu in Facebook, Reddit or Zillow. These apps usually share only the link, so the rent and location must be entered manually.

### Terms of use

DAHLIA and RentCast provide public APIs. The remaining sources are read from their web pages, and some of them, including Craigslist and AppFolio, restrict this in their terms of use. Vibe waits one second between requests to a site and stops if the site refuses. It is intended for one person's apartment search. Review the terms of each source before hosting or distributing Vibe.

## Interpreting the figures

- Rents are asking prices. For a large building, the figure is usually the price of the least expensive unit of that size.
- The typical rent is the median of similar listings that Vibe found. It does not represent the rent that tenants currently pay.
- **Tenants pay** is that rent, for homes nearby that were rented in the last three years. Owners report it to the Rent Board in steps of $250, and the city does not check it. It can include subsidized homes and single rooms, so it can be lower than what you will find.
- Craigslist locations are approximate, and distances and sub-neighborhoods based on them are approximate as well.
- Sub-neighborhood borders come from a 2006 city map. The city calls them general locations, and residents may draw them differently.
- Travel times are estimates for a weekday morning. They include an average wait, but no delays, and they leave out AC Transit, SamTrans, Golden Gate Transit and ferries. A place farther than about a mile from a Muni, BART or Caltrain stop shows only the distance. The timetables are as old as your copy of Vibe.
- Nearby places come from volunteers at OpenStreetMap, so some are missing or closed.
- Your places stay on the device. When you search for one, OpenStreetMap receives what you type. If you ask an agent, it receives the names of your places and the travel times.
- The safety score compares places within San Francisco. It says nothing about other cities, and it cannot tell how safe you will be. Single blocks can differ a lot from their area, many crimes are never reported, and a survey also picks up reputation. Small differences mean little. The score is as old as your copy of Vibe.
- Police report counts depend on foot traffic. They measure reports near the property, not the risk to a resident. Noise complaints have the same limits, because some neighborhoods call 311 more often than others.
- Eviction notices are for the whole block. A notice is not a completed eviction, and landlords do not have to file most notices for unpaid rent with the city, so the count is incomplete.
- Construction comes from building permits. A permit does not mean that work has started, and some finished projects are never closed.

## Configuration

No configuration is required. To add a RentCast key, use a different mail service or change where data is stored, copy `.env.example` to `.env` and edit the copy.

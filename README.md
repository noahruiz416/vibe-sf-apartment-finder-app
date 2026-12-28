# Vibe

Vibe is a search tool for San Francisco rentals. It collects listings from about 30 websites, combines
listings that describe the same home, and displays the results on a map. It is available as an iPhone app
and as a web app that runs on your own computer.

Each listing shows how its rent compares with similar homes in the neighborhood, the distance to Muni and
BART, and the number of police reports filed nearby in the last 90 days. You can save or hide listings, add
notes, and request an opinion from your own AI agents.

A typical search returns approximately 2,700 homes after duplicates have been combined.

## iPhone app

The app collects listings directly, so a computer is required only for installation. You will need:

- a Mac with [Xcode 27](https://apps.apple.com/app/xcode/id497799835) or later
- Node 24 or later
- an iPhone with iOS 16 or later, and a cable

```sh
npm ci
npm run ios
npx cap open ios
```

The last command opens Xcode. Complete the installation there:

1. Select **App** in the left sidebar and open **Signing & Capabilities**.
2. Select your name under **Team**. A free Apple account is sufficient.
3. If Xcode reports that the bundle identifier is unavailable, replace `app.vibe.apartments` with an identifier
   of your own.
4. Connect the iPhone, select it at the top of the window, and press Run. The first build takes several minutes.
5. When prompted, enable Developer Mode on the iPhone under Settings > Privacy & Security. You may also need to
   trust your developer certificate under Settings > General > VPN & Device Management.

Apps installed with a free Apple account stop opening after 7 days. Pressing Run in Xcode again renews the app
and preserves your saved listings. A paid developer account extends this period to one year.

The first search takes about a minute. Keep Vibe open until it finishes.

After pulling new code, run `npm ci` and `npm run ios`, then press Run in Xcode again.

## Web app

The web app requires Node 24 or later.

```sh
npm ci
npm start
```

Open http://localhost:8000. The first search takes about a minute. If port 8000 is already in use, start Vibe
with `VIBE_PORT=8001 npm start`.

Because the server has no login, it accepts connections only from the computer on which it runs. The iPhone
app and the web app store their data separately and do not synchronize.

## Daily updates

On macOS or Linux, the following command schedules a refresh every day at 7:00, whether or not Vibe is open:

```sh
npm run schedule 07:00
```

The schedule uses launchd on macOS and cron on Linux. On macOS, store the Vibe folder outside Desktop, Documents
and Downloads, because the system can prevent background jobs from reading those locations. If a Mac is asleep
at the scheduled time, the refresh runs when it wakes. Output is written to `data/refresh.log`. To remove the
schedule, run `npm run schedule off`.

The iPhone app refreshes when it is first opened each day. It does not depend on background refresh, since iOS
often does not permit it. A daily reminder can be enabled in Settings.

While open, both versions also refresh every 6 hours. A refresh can be started manually with the button beside
the time of the last update. The **New** view lists homes that appeared in the last 24 hours.

## Price history

Vibe records every price that a listing has had. The listing's history shows when it was found, when its price
changed and when it was removed, for each site on which it appeared. Sorting by **Biggest drop** shows only
homes whose rent has decreased, with the largest reductions first.

The **Trends** page shows the typical rent for each home size by day, together with price changes among your saved
listings. It includes only the days on which Vibe collected listings, so scheduling daily updates is recommended.

Prices per week or per night are converted to a monthly rent, and the listing states the original price. Stays of less than
four weeks are labeled **Short stay**. Sorting by **Lowest price** places these stays and likely scams after all other homes.

## Scam detection

Vibe estimates the probability that each listing is a scam, meaning a fraudulent post for a home that does not exist
or that its author has no right to rent. The listing shows the features that contributed most to the estimate. To review
doubtful listings first, sort by **Most suspicious**. To exclude those at 50% or above, enable **Hide likely scams** in
the filters.

The classifier is a logistic regression. Its weights start from hand-set values, based on common characteristics of
rental scams:

- a rent far below the typical level, with no explanation in the post
- a rent far below the price that other sites show for the same building
- text shared with another unusually cheap post, or left over from an unrelated advertisement
- a site where anyone can post, the absence of photos, or a request to wire money

However, Vibe cannot inspect an apartment or verify its ownership. Because of this, always view a home in person before
paying.

The model is retrained on your device with labels from two sources. The first is your own reviews, which you submit by
pressing **Legitimate** or **Scam** once you know the answer. The hand-set weights act as a Gaussian prior, so about six
reviews are needed to change the assessment of a type of listing, and a single wrong label has little effect. Listings
that you label as scams move to **Hidden**, and unusually cheap posts that reuse their text receive a higher estimate.

The second source is Craigslist. When a post disappears, Vibe checks whether it was flagged or was deleted by its
author. This is a noisier label with a sample weight of 0.3, because users flag spam as well as scams.

The Settings page reports how many of up to 100 labeled listings the model classifies correctly, before and after
training. The second figure uses leave-one-out cross-validation, so each listing is tested on a model that was trained
without it. The probabilities have not been calibrated against a separate set of labeled listings. Training is not
shared between the iPhone app and the web app.

## Rent control and building records

For listings with a street address, Vibe uses the city's building records to show the year of construction,
the number of homes in the building, and the number of open housing violations. To limit the results to older
buildings, enable **Likely rent-controlled** in the filters.

A building is described as likely rent-controlled if it contains two or more homes and was built before 1979.
Exceptions exist, so confirm this with the landlord. The records do not cover houses or condominiums, and listings
without an address cannot be matched. Because of this, the filter omits some homes that qualify.

## Sharing

To share a single home, open it and press the share button. To share several, press **Share** on the **Saved** page.
The iPhone app opens the standard share sheet, while the web app offers email and copying. Recipients receive the
rent, size, address and a link to the original post, and they do not need Vibe. Your notes are included only if you
choose to add them.

## Email alerts

The web app can send an email when it finds a suitable home. An alert is sent when a home meets all of the following
conditions:

- It matches your search.
- It is new, or its rent has decreased.
- Its rent is no higher than is typical for its size and area.
- Its [estimated scam probability](#scam-detection) is below 50%.

To enable alerts:

1. Set your filters.
2. Create a [Google app password](https://myaccount.google.com/apppasswords). Google requires 2-Step Verification
   for this.
3. In **Settings**, enter your Gmail address and the app password. Vibe then sends a test message to your address.

Vibe checks for alerts after every refresh, so the computer must be on and either running Vibe or scheduled for daily
updates. You are also notified when a saved home changes price, is removed or becomes available again, regardless of
your search.

To send the same alerts to another person, enter their address under **Also send to**. All messages are sent from your
own account. To use a mail service other than Gmail, set `VIBE_SMTP_URL` in `.env`. The iPhone app does not send email.

## Agents

Your own AI agents can comment on the listings that you view and can search Vibe independently. Refer to the
[agent guide](docs/agents.md) for setup instructions.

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

The [data pipeline guide](docs/pipeline.md) describes how these listings are processed.

### Facebook, Reddit and Zillow

These sites do not permit automated collection of their listings. The same applies to Apartments.com, HotPads, Trulia,
Redfin, Realtor.com, Homes.com, RentCafe and Zumper. Vibe does not attempt to circumvent these restrictions. Listings
from these sites can be added manually:

1. Press **+** beside the settings icon. The dialog contains links that open Facebook, Reddit and Zillow with your rent
   and bedroom preferences applied.
2. Copy the link to a post, and its text if possible, and paste both into the dialog.
3. Review the rent, size and location that Vibe has read from the text, correct any errors, and save.

The listing appears under **Saved** and is treated in the same way as any other listing.

On a computer, a bookmark can replace the copying. Create a bookmark with the following address, then select the text of
a listing and open the bookmark:

```
javascript:void open('http://localhost:8000/?add='+encodeURIComponent([location.href,document.title,getSelection()].join('\n')))
```

On an iPhone, create a shortcut in the Shortcuts app:

1. Enable **Show in Share Sheet** and allow the shortcut to receive URLs and text.
2. Add the **URL Encode** action, with Shortcut Input as its input.
3. Add the **Open URLs** action with `vibe://add?text=` followed by the URL Encoded Text.

The shortcut is then available from the Share menu in Facebook, Reddit and Zillow. These apps usually share only the
link, so the rent and location must be entered manually.

Zillow and Facebook also offer free alerts for saved searches.

### Terms of use

DAHLIA and RentCast provide public APIs. The remaining sources are read from their web pages, and some of them, including
Craigslist, restrict this in their terms of use. Vibe waits one second between requests to a site and stops if the site
refuses. It is intended for one person's apartment search. Review the terms of each source before hosting or
distributing Vibe.

## Interpreting the figures

- Rents are asking prices. For a large building, the figure is usually the price of the least expensive unit of that size.
- The typical rent is the median of similar listings that Vibe found. It does not represent the rent that tenants
  currently pay.
- Craigslist locations are approximate, and distances based on them are approximate as well.
- Police reports are most numerous where the most people are present, so downtown areas always have high counts.

## Configuration

No configuration is required. To add a RentCast key, use a different mail service or change where data is stored, copy
`.env.example` to `.env` and edit the copy.

## Development

```sh
npm test
npm run test:live   # sends requests to the real sites
npm run dev         # reloads after each edit; requires `npm start` in another terminal
```

- `src/engine/` collects, stores and searches listings. The iPhone app and the server share this code. The
  [data pipeline guide](docs/pipeline.md) describes it and explains how to add a source.
- `src/components/` contains the interface, and `src/client/` contains its search state and its connection to the engine.
- `src/shared/` contains code that the interface and the server both use, such as how a listing is worded in a message.
- `server/` contains the features specific to a computer: the web server, the daily schedule, email and MCP.
- `ios/` contains the Xcode project.

The tests use fictional listings. Please do not commit real ones.

## Contributing and reuse

The [contributor guide](.github/CONTRIBUTING.md) covers local checks, test data and the review of third-party material. See the [security policy](.github/SECURITY.md) to report a vulnerability privately.

Licensing is pending a rights review. This repository does not yet grant an open-source license. Existing third-party terms still apply.

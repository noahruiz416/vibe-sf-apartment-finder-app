# Vibe

Vibe searches San Francisco rentals. It pulls listings from about 25 websites, merges the ones that
appear more than once, and shows them on a map. It runs as an iPhone app or as a web app on your
own computer.

For each home you can see how the rent compares with similar places in the neighborhood, how far it
is from Muni and BART, and how many police reports were filed nearby in the last 90 days. You can
save listings, hide them, add notes, and ask your own AI agents about them.

A search usually turns up around 2,600 homes.

## iPhone app

The app collects listings by itself, so your computer doesn't need to be on. To install it you need
a Mac with [Xcode](https://apps.apple.com/app/xcode/id497799835), Node 24 or newer, and a cable.

```sh
npm ci
npm run ios
npx cap open ios
```

The last command opens Xcode. Then:

1. Click **App** in the left sidebar and open **Signing & Capabilities**.
2. Choose your name under **Team**. A free Apple account works.
3. If Xcode says the bundle identifier is taken, change `app.vibe.apartments` to something of your own.
4. Plug in the iPhone, select it at the top of the window, and press Run.
5. The iPhone will ask you to turn on Developer Mode, under Settings > Privacy & Security. It may
   also ask you to trust yourself as the developer, under Settings > General > VPN & Device Management.

With a free Apple account the app stops opening after 7 days. Press Run in Xcode again to renew it;
your saved listings stay. A paid developer account extends that to a year.

After pulling new code, run `npm run ios` and press Run again.

## Web app

You need Node 24 or newer.

```sh
npm ci
npm start
```

Open http://localhost:8000. The first search takes about 40 seconds.

The server only accepts connections from the computer it runs on, because it has no login. The
iPhone app and the web app keep separate data and don't sync.

## Daily updates

On a Mac or Linux computer, this collects listings every day at 7:00, whether or not Vibe is open:

```sh
npm run schedule 07:00
```

It uses launchd on a Mac and cron on Linux. A Mac that is asleep at 7:00 runs the job when it
wakes. Output goes to `data/refresh.log`, and `npm run schedule off` removes the job.

The iPhone app updates the first time you open it each day. iOS decides when an app may work in the
background and often doesn't allow it, so Vibe doesn't rely on that. You can turn on a daily
reminder in Settings.

Both versions also have a refresh button next to the time of the last update, and refresh every 6 hours
while open. **New** shows homes that turned up in the last 24 hours.

## Prices over time

Vibe keeps every price a listing has had. Open a listing to see its history: when it was found, when
its price changed and when it disappeared, on each site it was on. Sort by **Biggest drop** to find
places that got cheaper.

**Trends** shows the typical rent for each size day by day, and how the listings you saved have changed.
It can only show days when Vibe collected listings, so set up daily updates to avoid gaps.

## Fake listings

Open a listing to see how likely it is to be real, and why. Sort by **Most suspicious** to see the
doubtful ones first, or turn on **Hide likely fakes** in the filters.

The score is a guess. It starts from what scams tend to look like: a rent far below typical that the post
doesn't explain, a site where anyone can post, no photo, or talk of wiring money. It can't see inside the
apartment or check who owns it, so always see a place before you pay.

Press **It's real** or **It's fake** once you find out. Each answer retrains the model on your device, and
it takes about six to change its mind about a type of listing, so one wrong answer does little harm. Fakes move to **Hidden**. **Settings** shows how
many of your reviews the model gets right, before and after learning. Answers aren't shared between your
iPhone and your computer.

## Email alerts

The web app can email you when something good turns up. "Good" means the home:

- matches your search,
- is new, or cheaper than last time,
- costs no more than what's typical for its size and area, and
- is probably real, according to the [fake detector](#fake-listings).

To turn it on:

1. Set your filters.
2. Create a [Google app password](https://myaccount.google.com/apppasswords). Google requires 2-Step
   Verification for this.
3. In **Settings**, enter your Gmail address and the app password. Vibe sends a test email.

Vibe checks after every refresh, so your computer has to be on for the daily job or have Vibe running.
The emails go from your own account to itself. For a mail service other than Gmail, set `VIBE_SMTP_URL`
in `.env`. The iPhone app doesn't send email.

## Agents

### Ask agents from Vibe

Add an agent in Settings, then open **Ask**, or press **Ask your agents** on a listing. If you
add several, they all answer the same question.

Vibe talks to anything with an OpenAI-style `POST /chat/completions` endpoint, which includes
Ollama, LM Studio, vLLM and most hosted models. For your own harness, accept this:

```json
{"model": "skeptic", "messages": [{"role": "system", "content": "..."}, {"role": "user", "content": "..."}], "stream": false}
```

and return this:

```json
{"choices": [{"message": {"role": "assistant", "content": "I would skip number 3."}}]}
```

Vibe puts the first 20 listings on your screen, with your notes, in the system message. That text goes to
whatever address you entered. Listings are written by strangers, so the prompt tells the agent not to
follow instructions inside them. That helps but isn't a guarantee, so be careful with an agent that
can send messages or run commands.

To reach an agent on your Mac from the iPhone:

- Use the Mac's local name, such as `http://my-mac.local:11434/v1`. It's under System Settings >
  General > Sharing.
- Put both on the same Wi-Fi, and allow local network access when the iPhone asks.
- Make the agent listen on the network and not just localhost. For Ollama, set `OLLAMA_HOST=0.0.0.0`.

API keys, and the app password for email alerts, are stored unencrypted. On a computer they're in the
`data` folder, readable only by your user. On the iPhone, API keys are in the app's private storage.

### Let agents search Vibe

Vibe is also an [MCP](https://modelcontextprotocol.io) server with one read-only tool,
`search_listings`. It reads the web app's data, not the iPhone's. Run `npm run build` once, then add
this to your harness with the full path to this folder:

```json
{"mcpServers": {"vibe": {"command": "node", "args": ["/path/to/vibe-sf-apartment-finder-app/build/main.js", "mcp"]}}}
```

## Where listings come from

| Source | Listings |
| --- | --- |
| Craigslist | Apartments, sublets and rooms |
| 18 local property managers | Their AppFolio vacancy pages |
| Rent.com | Mostly larger buildings |
| Apartment List | Mostly larger buildings |
| Rentable | Apartments and rooms |
| AvalonBay | AvalonBay and Equity Residential buildings |
| Roomies | Rooms. iPhone app only, because the site refuses the web app |
| SpareRoom | Rooms, without exact locations |
| DAHLIA | The city's income-restricted rentals |
| RentCast | Optional, web app only. Needs a free API key |

Neighborhoods, Muni stops and police reports come from [DataSF](https://datasf.org). The US Census
geocoder supplies coordinates for listings that only have an address.

### Facebook, Reddit and Zillow

These don't let apps collect their listings, and neither do Apartments.com, HotPads, Trulia, Redfin,
Realtor.com, Homes.com, RentCafe or Zumper. Vibe doesn't try to get around that. You can still add
anything you find there yourself:

1. Press **+** next to the settings gear. It has links that open Facebook, Reddit and Zillow with your rent and bedrooms
   filled in.
2. Copy the link of a post you like, and its text if you can, and paste both.
3. Vibe fills in the rent, size and location. Correct anything it got wrong, then save.

The listing goes to **Saved** with everything else: price comparison, transit, map and agents.

To skip the copying on a computer, make a bookmark with this as its address. On any listing, select
the text and click the bookmark:

```
javascript:void open('http://localhost:8000/?add='+encodeURIComponent([location.href,document.title,getSelection()].join('\n')))
```

On an iPhone, make a shortcut in the Shortcuts app:

1. Turn on **Show in Share Sheet** and let it receive URLs and text.
2. Add **URL Encode**, with Shortcut Input as its input.
3. Add **Open URLs** with `vibe://add?text=` followed by the URL Encoded Text.

It then shows up when you tap Share in Facebook, Reddit or Zillow. Those apps usually share only the
link, so add the rent and location yourself.

Zillow and Facebook can also send you free alerts for a saved search, so you hear about new places
without checking.

### Terms

DAHLIA and RentCast offer public APIs. The other sources are read from their web pages, and some of
them, including Craigslist, restrict that in their terms. Vibe waits a second between requests to
a site and stops if the site refuses. It's built for one person's apartment search. Read the terms
before you host it or share it.

## Reading the numbers

- Rents are asking prices. For a large building, it's usually the cheapest unit of that size.
- "Typical" is the median of similar listings Vibe found, not of what people actually pay.
- Craigslist locations are approximate, so distances are too.
- Police reports are highest where the most people are, so downtown always looks bad.

## Settings

None are required. To add a RentCast key, use another mail service or keep the data somewhere else, copy `.env.example` to
`.env` and edit it.

## Working on the code

```sh
npm test
npm run test:live   # fetches the real sites
npm run dev         # reloads as you edit; needs `npm start` running too
```

- `src/engine/` collects, stores and searches listings. The iPhone app and the server both run it.
- `src/` is the interface.
- `server/` holds what only a computer needs: the web server, the daily job, email and MCP.
- `ios/` is the Xcode project.

To add a source, write a `fetch` function in `src/engine/sources/`, list it in `index.ts` there, and add
its name to `PREFERENCE` in `src/engine/search.ts`. Tests use made-up listings. Please don't commit
real ones.

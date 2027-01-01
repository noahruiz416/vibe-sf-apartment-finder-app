# Data pipeline

A refresh usually takes about 45 seconds. Vibe checks roughly 30 websites from your computer or phone, then groups posts that describe the same home.

```mermaid
flowchart TD
  sites[Rental sites] --> collect[1. Collect]
  collect --> place[2. Place]
  place --> track[3. Track]
  track --> compare[4. Compare]
  city[City open data] --> compare
  compare --> save[5. Save]
  save --> show[6. Show]
  you[Your saves, notes and reviews] --> show
  save -.->|previous results| track
```

[`refresh()`](../src/engine/refresh.ts) runs steps 1 through 5. It saves once when all sites have answered the search, so you see the listings, and again after it has read individual listings. The first time, when there is nothing to look at yet, it also saves what each site found as soon as that site is done, at most every 3 seconds. In a simulated first refresh of 2,280 listings, that showed the first ones after 10 seconds instead of 32. Changing a filter runs only step 6.

## 1. Collect

[`collect.ts`](../src/engine/collect.ts), [`sources/`](../src/engine/sources)

Vibe queries sites in parallel. Within a site, it sends one request at a time and waits a second between requests. The slowest site sets the pace. Rent.com alone can return 20 pages.

If a site refuses a request (HTTP 401, 403 or 429), Vibe keeps what it has and stops automatic requests to that site for this refresh. Opening a listing yourself still makes one request. Other failures, such as a dropped connection, get up to three attempts. If more than half the sites fail that way, the desktop server retries the refresh within ten minutes.

Each site has its own file, which converts its pages into a common structure, `Raw` in [`model.ts`](../src/engine/model.ts). A listing with unexpected data is skipped, and the failure of one site does not affect the others. Craigslist posts that do not offer a home, such as parking spaces, offices and requests for housing, are excluded.

Search results omit some information. For Craigslist and RentSFNow, Vibe also opens individual listings for up to 30 seconds per site. Saved listings are opened first, followed by unusually cheap listings, starting with rents under $700, and then the most recent ones. The remaining listings are opened when you view them. No listing is opened more than once.

When a Craigslist post disappears, Vibe requests its page to determine whether it was flagged or was deleted by its author. These outcomes carry less weight than [your own reviews](user-guide.md#how-reviews-affect-the-score).

## 2. Place

[`geocode.ts`](../src/engine/geocode.ts), [`geo.ts`](../src/engine/geo.ts)

Some sites provide only a street address. Vibe sends these addresses to the US Census geocoder in a single request, and then queries the city's address database for any that the Census did not find. Most of these belong to newer buildings. Results are stored, so later refreshes look up only addresses that are new or still unresolved.

Coordinates are matched to one of the city's 41 neighborhoods, and listings outside San Francisco are discarded. A second city map, SF Find, divides San Francisco into 117 smaller areas such as Lower Nob Hill. Vibe uses it for the sub-neighborhood filter only. Typical rents still use the 41 neighborhoods. If this map is unavailable, listings keep the areas they had.

SpareRoom provides neither addresses nor coordinates, so its rooms have a neighborhood but no smaller area, and do not appear on the map.

## 3. Track

[`track.ts`](../src/engine/track.ts)

This step compares the current listings of each site with its previous listings.

| Situation | Action |
| --- | --- |
| A listing is new | The time of its first appearance is recorded |
| The rent has changed | The new rent is added to the price history |
| A listing is missing | Mark it removed after two complete searches miss it at least an hour apart, or as soon as Craigslist confirms removal |
| The search was incomplete, or the site varies the order of its pages, as Rentable does | A listing is marked as removed 5 days after it was first missing |
| Fewer than half of the listings remain | A fault at the site is assumed, and the 5-day period applies |
| Most rents or bedroom counts are missing | The results are rejected and the site is reported as failed |
| The site fails | Its listings are retained, then removed once the site has failed for 5 days |

These rules compensate for unreliable sites. Apartment List occasionally omits listings from a page, for example, and a site that has changed its layout can appear to have no listings at all.

## 4. Compare

[`enrich.ts`](../src/engine/enrich.ts), [`duplicates.ts`](../src/engine/duplicates.ts), [`opendata.ts`](../src/engine/opendata.ts), [`buildings.ts`](../src/engine/buildings.ts)

Vibe first adds information from public records: the distance to BART and Muni, the number of police reports of theft, violence or damage within 400 meters in the last 90 days, and the age, size and open housing violations of the building. It also adds what tenants nearby pay, from the [housing inventory](https://data.sf.gov/d/gdc7-dmcn) that owners file with the San Francisco Rent Board ([`tenants.ts`](../src/engine/tenants.ts)). Vibe takes homes rented in the last three years within 400 meters with as many bedrooms, and shows the $250 range that holds the median. It needs at least 10 homes. This range does not affect the scam score or the typical rent. The inventory is in the public domain, and Vibe downloads it at most every 30 days.

Three more city records describe the surroundings ([`nearby.ts`](../src/engine/nearby.ts)). Vibe downloads each at most every 7 days, does not retry, and gives up after 20 seconds. It asks for them after it has placed the listings, so they do not delay the first save. If a download fails, the previous copy is used. None of them affects the scam score.

| Record | What Vibe counts |
| --- | --- |
| [Eviction notices](https://data.sf.gov/d/5cei-gny5) | Notices on the same block in the last three years. The city removes the building number. |
| [311 cases](https://data.sf.gov/d/vw6y-z8j6) | Places within 400 meters with a noise complaint in the last year. Several complaints about one place count once. |
| [Building permits](https://data.sf.gov/d/i98e-djp9) | Sites within 100 meters with an unfinished permit from the last two years for a new building, a demolition, or an alteration of $250,000 or more. Permits issued over the counter are left out, because most are for interior work. |

Evictions and projects need a listing with a street number, because a rough position could be a block away.

The city's data is stored locally for 3 to 90 days, depending on how often it changes.

Vibe assigns posts the same `group_id` only if the home type and bedroom count match and one of these rules applies.

- Both are on sites for larger buildings (Rent.com, Apartment List, Rentable or AvalonBay) and share a street address. Rents are not compared, because some of these sites include fees.
- They are on any other two sites, and either share an address with rents within 2%, or have the same rent and are located within 60 meters of each other.
- They are on the same site and have the same rent and headline. On Craigslist, the headline may differ if the size is the same, or missing from both, and the photo is also the same. Without the same photo, they need the same location and either a known size or an unusual rent, such as $3,599.

Only posts with the same street address or the same rent can match, so Vibe compares just those. Addresses that specify different units are never matched. Uncertain cases remain separate, because a visible duplicate causes less harm than a home that has been hidden by mistake.

Finally, each rent is compared with the median for homes of the same type and size in the neighborhood. If fewer than 8 comparable homes are available, the median for the city is used. A home that appears on several sites is counted once. Weekly and nightly prices are converted to a monthly rent before the comparison, and stays of less than four weeks are left out, because their price may cover the whole stay ([`terms.ts`](../src/engine/terms.ts)).

## 5. Save

[`storage.ts`](../src/engine/storage.ts), [`server/storage.ts`](../server/storage.ts)

All data is stored as JSON files, in the `data` folder on a computer or in the private storage of the iPhone app.

| File | Contents |
| --- | --- |
| `state` | All listings with their price history, the result of the last run for each site, and the coordinates of known addresses |
| `details` | Information from the individual pages of listings |
| `trends` | The median rents for each day |
| `marks`, `reviews` | Your saved and hidden homes, notes and reviews |
| `outcomes` | Whether the last 500 removed Craigslist posts were flagged or deleted, with their features |
| `agents` | The agents you added, with their API keys |
| `alert` | Your email alert, with the app password and what it has already told you (web app only) |
| `neighborhoods`, `areas`, `tenants`, `evictions`, `noise`, `projects`, `muni`, `crimes`, `parcels`, `cases` | Copies of the city's data |

Removed listings are deleted 60 days after they were last seen, unless you have saved, hidden or annotated them. Saves, notes and reviews are stored for every copy of a home, so they are preserved when one site removes its listing. Each file is written in full before it replaces the previous version, so an interruption cannot damage it.

## 6. Show

[`search.ts`](../src/engine/search.ts), [`trust.ts`](../src/engine/trust.ts), [`index.ts`](../src/engine/index.ts)

Some parts of a listing are worked out only when they are shown, from files that ship with Vibe:

- **Travel times** ([`commute.ts`](../src/engine/commute.ts)) use the average weekday morning timetables of Muni, BART and Caltrain, from 7 to 10. Vibe works out the best way to each of your places from every stop once, then adds the walk from each home. A trip includes walking at 80 meters a minute, half the time between departures as the wait, and up to four rides. For 125 test trips, the median difference from a simulation of the full timetable was 1.6 minutes, and 90% were within 6.1 minutes. Trips to downtown Berkeley came out about 6 minutes too long.
- **Nearby places** ([`amenities.ts`](../src/engine/amenities.ts)) come from OpenStreetMap. Parks are measured from their edge.
- **Distances** to your places are straight lines.
- **Safety scores** ([`safety.ts`](../src/engine/safety.ts)) belong to the smaller area, or to the neighborhood if the area is unknown. [Safety score](#safety-score) explains them.

[`scripts/city-data.py`](../scripts/city-data.py) and [`scripts/safety.py`](../scripts/safety.py) make [the files](../src/engine/bundled/NOTICE.md).

Listings with the same `group_id` are displayed as one home. The listing from the source closest to the landlord is used, and missing information is taken from the other copies. Weekly and nightly prices are converted to a monthly rent ([`terms.ts`](../src/engine/terms.ts)). The scam classifier then scores the home, and your filters and sort order are applied.

Vibe recomputes the list on demand, so a review affects scores immediately.

### Safety score

The score is Vibe's own. It runs from 1 to 99, and 50 is the average of the city, where each resident counts the same. It covers 37 neighborhoods and 113 smaller areas, and has five parts:

| Part | Weight | Source |
| --- | --- | --- |
| How safe residents feel walking in their neighborhood by day and at night | 35% | [City Survey 2026](https://data.sf.gov/d/nufj-bfbw) |
| Violence: assault, robbery, homicide, sex and weapons offenses | 25% | [Police reports](https://data.sf.gov/d/wg3w-h783), 12 months |
| 911 and other police calls from the public about fights, assaults, threats, robberies and weapons | 15% | [Dispatched calls](https://data.sf.gov/d/2zdj-bwza), 12 months |
| Theft and damage: burglary, larceny, stolen vehicles, vandalism, arson | 15% | [Police reports](https://data.sf.gov/d/wg3w-h783), 12 months |
| Crashes with injuries | 10% | [Traffic crashes](https://data.sf.gov/d/ubvf-ztfx), 36 months |

Residents come from the [Census estimates](https://data.sf.gov/d/4qbq-hvtt), and the borders from the city's maps of [neighborhoods](https://data.sf.gov/d/j2bu-swwd) and [smaller areas](https://data.sf.gov/d/gfpk-269f).

**Why several sources.** In a national survey, victims said that only about 48% of violent crimes and 30% of property crimes in 2024 were reported to police ([Bureau of Justice Statistics](https://bjs.ojp.gov/document/cv24.pdf), table 4). Calls and the survey can show some of what the reports miss.

**Why not per resident.** Rates per resident and rates per person present give very different maps of crime ([Johnson, Andresen and Malleson, 2021](https://eprints.whiterose.ac.uk/id/eprint/160827/)). A study of theft from people in London found the number of people there on a workday to be the best measure ([Malleson and Andresen, 2016](https://eprints.whiterose.ac.uk/id/eprint/97074/)). Vibe has no such count. So it divides by the square root of residents times area, halfway between a rate per resident and a rate per square kilometer. This formula is our own choice.

**How the rest works:**

- The city places most incidents at the nearest crossing, which is often the border of two areas. The script spreads each one over a few hundred meters.
- Each part is compared with the rest of the city before the weights apply. The logarithm of a count is used, so that one extreme place does not flatten the others.
- Neighborhoods with few survey answers are pulled toward the average, as if 15 more people had given it.
- The survey and the number of residents exist only for whole neighborhoods. A smaller area shares them with the neighborhood that covers most of it, so only the counts tell the areas of one neighborhood apart.
- Treasure Island has only 4 survey answers. Its score does without the survey, and its areas share it.
- Golden Gate Park, Lincoln Park and McLaren Park have too few residents for a score. The Presidio has none because the [United States Park Police](https://presidio.gov/visit/public-safety) work there, and the city's reports miss most of what they handle.
- Calls marked as domestic violence are left out of the calls. The police reports do not separate them.

The weights are a judgment, not a finding. When each weight was changed at random by up to half, the order of the neighborhoods stayed nearly the same (rank correlation of at least 0.95 in 2,000 tries). With the survey alone, the correlation is 0.77.

## Example

Rent.com lists a fictional one-bedroom at 100 Example St for $3,200, down from $3,400 yesterday. RentSFNow lists “100 Example #4” for $3,150. Rent.com supplies coordinates. The Census geocoder places the second address in the same neighborhood, the Mission.

The addresses match and the rents differ by less than 2%. Vibe stores both posts under one `group_id` and keeps Rent.com’s price change in its history. The card shows the landlord’s $3,150 offer and links to both sites. With a neighborhood median of $3,500, that puts the home 10% below the median.

## Inspecting a refresh

The command `npm run refresh`, or `vibe refresh` if you used the installer, performs steps 1 to 5 and prints a summary:

```
Craigslist: 1678
Rent.com: 777
...
4041 listings: 21 new, 4 with a new rent. 13 are gone.
3966 have a place on the map. Opened 27 for details.
Merged into 2712 homes.
```

Run `npm run test:live` only after changing a source and checking that live requests are permitted. It contacts the sites without updating your saved data.

## Adding a source

Read the terms of the site first. A `robots.txt` that allows a page does not replace them.

1. Create a file in `src/engine/sources/` that exports `fetch`. The functions `paginate` and `collect` in [`base.ts`](../src/engine/sources/base.ts) handle pagination and invalid listings.
2. Set `complete` to true only if the result contains every listing on the site. Otherwise, available homes will be marked as removed.
3. Add the source to `sources/index.ts` and to `PREFERENCE` in `search.ts`, which ranks sources by their proximity to the landlord.
4. If anyone can post on the site, add it to `OPEN_SITES` in `trust.ts`. Otherwise the scam score treats it as a site where only landlords and managers list. If the site shows one starting price per size for a whole building, add it to `BUILDING_SOURCES` in `duplicates.ts`.
5. If the individual pages of the site contain additional information, also export `details`.
6. Add the source to the table in the [user guide](user-guide.md#sources).

## Known limitations

- Craigslist has more than 1,600 posts, and a refresh opens about 30 of them. The others are opened only when you view them. This mainly affects the scam classifier, which is more accurate when the full text is available.
- Craigslist authors position their own map markers, often approximately, so distances and neighborhoods can be inaccurate.
- The iPhone app and the web app run separate pipelines and do not share data.

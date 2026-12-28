# Data pipeline

A refresh converts the listings of about 30 websites into a single list of homes. It takes approximately 45 seconds and
runs entirely on your iPhone or computer, without a central server.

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

The function `refresh()` in [`refresh.ts`](../src/engine/refresh.ts) performs steps 1 to 5 in order. Step 6 is performed
each time the interface requests listings.

## 1. Collect

[`collect.ts`](../src/engine/collect.ts), [`sources/`](../src/engine/sources)

All sites are queried in parallel. Each site receives one request at a time, with a pause of one second between requests.
Because of this, the slowest site determines the duration of a refresh. This is usually Rent.com, which has 20 pages of results,
or a site whose listings are opened individually.

A request that a site refuses (HTTP 401, 403 or 429) is not repeated. After a refusal, Vibe sends that site no more
requests in the same search, which includes opening its listings. The results found before the refusal are kept, and the
site is asked again only when the next refresh is due. However, a listing that you open yourself is still requested once. Requests that fail for another reason, such as a lost connection, are tried three times. If more than half
of the sites fail for such a reason, the web app starts another refresh within 10 minutes.

Each site has its own file, which converts its pages into a common structure, `Raw` in
[`model.ts`](../src/engine/model.ts). A listing with unexpected data is skipped, and the failure of one site does not
affect the others. Craigslist posts that do not offer a home, such as parking spaces, offices and requests for housing, are
excluded.

Search results omit some information. For Craigslist and RentSFNow, Vibe also opens individual listings for up to 30
seconds per site. Saved listings are opened first, followed by unusually cheap listings, starting with rents under $700, and then the most recent ones. The
remaining listings are opened when you view them. No listing is opened more than once.

When a Craigslist post disappears, Vibe requests its page to determine whether it was flagged or was deleted by its
author. The result is used to [train the scam classifier](../README.md#scam-detection).

## 2. Place

[`geocode.ts`](../src/engine/geocode.ts), [`geo.ts`](../src/engine/geo.ts)

Some sites provide only a street address. Vibe sends these addresses to the US Census geocoder in a single request, and
then queries the city's address database for any that the Census did not find. Most of these belong to newer buildings.
Results are stored, so later refreshes look up only addresses that are new or still unresolved.

Coordinates are matched to one of the city's 41 neighborhoods, and listings outside San Francisco are discarded. SpareRoom
provides neither addresses nor coordinates, so its rooms have a neighborhood but do not appear on the map.

## 3. Track

[`track.ts`](../src/engine/track.ts)

This step compares the current listings of each site with its previous listings.

| Situation | Action |
| --- | --- |
| A listing is new | The time of its first appearance is recorded |
| The rent has changed | The new rent is added to the price history |
| A listing is missing | It is marked as removed after two full searches, at least one hour apart, do not find it, or immediately if Craigslist confirms the removal |
| The search was incomplete, or the site varies the order of its pages, as Rentable does | A listing is marked as removed 5 days after it was first missing |
| Fewer than half of the listings remain | A fault at the site is assumed, and the 5-day period applies |
| Most rents or bedroom counts are missing | The results are rejected and the site is reported as failed |
| The site fails | Its listings are retained, then removed once the site has failed for 5 days |

These rules compensate for unreliable sites. Apartment List occasionally omits listings from a page, for example, and a
site that has changed its layout can appear to have no listings at all.

## 4. Compare

[`enrich.ts`](../src/engine/enrich.ts), [`duplicates.ts`](../src/engine/duplicates.ts),
[`opendata.ts`](../src/engine/opendata.ts), [`buildings.ts`](../src/engine/buildings.ts)

Vibe first adds information from public records: the distance to BART and Muni, the number of police reports within 400
meters, and the age, size and open housing violations of the building. The city's data is stored locally for 3 to 90 days,
depending on how often it changes.

Listings that describe the same home then receive the same `group_id`. This is rule-based entity resolution, and it favors
precision over recall. They must be of the same type, have the same number
of bedrooms, and meet one of the following conditions:

- Both are on sites for larger buildings (Rent.com, Apartment List, Rentable or AvalonBay) and share a street address.
  Rents are not compared, because some of these sites include fees.
- They are on any other two sites, and either share an address with rents within 2%, or have the same rent and are located
  within 60 meters of each other.
- They are on the same site and have the same rent and headline. On Craigslist, the headline may differ if the
  photo is the same, or if the location is the same and the listings also share a size or an unusual rent, such as $3,599.

Addresses that specify different units are never matched. Uncertain cases remain separate, because a visible duplicate
causes less harm than a home that has been hidden by mistake.

Finally, each rent is compared with the median for homes of the same type and size in the neighborhood. If fewer than 8
comparable homes are available, the median for the city is used. A home that appears on several sites is counted once.
Weekly and nightly prices are converted to a monthly rent before the comparison, and stays of less than four weeks are
left out, because their price may cover the whole stay ([`terms.ts`](../src/engine/terms.ts)).

## 5. Save

[`storage.ts`](../src/engine/storage.ts), [`server/storage.ts`](../server/storage.ts)

All data is stored as JSON files, in the `data` folder on a computer or in the private storage of the iPhone app.

| File | Contents |
| --- | --- |
| `state` | All listings with their price history, the result of the last run for each site, and the coordinates of known addresses |
| `details` | Information from the individual pages of listings |
| `trends` | The median rents for each day |
| `marks`, `reviews` | Your saved and hidden homes, notes and reviews |
| `outcomes` | Whether earlier Craigslist posts were flagged or deleted, with their features |
| `neighborhoods`, `muni`, `incidents`, `parcels`, `cases` | Copies of the city's data |

Removed listings are deleted 60 days after they were last seen, unless you have saved, hidden or annotated them. Saves,
notes and reviews are stored for every copy of a home, so they are preserved when one site removes its listing. Each file
is written in full before it replaces the previous version, so an interruption cannot damage it.

## 6. Show

[`search.ts`](../src/engine/search.ts), [`trust.ts`](../src/engine/trust.ts), [`index.ts`](../src/engine/index.ts)

Listings with the same `group_id` are displayed as one home. The listing from the source closest to the landlord is used,
and missing information is taken from the other copies. Weekly and nightly prices are converted to a monthly rent
([`terms.ts`](../src/engine/terms.ts)). The scam classifier then scores the home, and your filters
and sort order are applied.

The results of this step are not stored. Because of this, a new review affects every estimate immediately, without a refresh.

## Example

The following fictional one-bedroom apartment at 100 Example St is listed on two sites.

1. Collect: Rent.com lists it for $3,200 with coordinates. RentSFNow lists "100 Example #4" for $3,150 without coordinates.
2. Place: The Census geocoder resolves the RentSFNow address. Both listings are in the Mission.
3. Track: Rent.com listed the apartment for $3,400 the day before, so its history now contains two prices. The RentSFNow
   listing is new.
4. Compare: The addresses match and the rents differ by less than 2%, so the listings are combined. The median rent for a
   one-bedroom apartment in the Mission is $3,500, which places this home 10% below the typical rent.
5. Save: Both listings are stored with the same `group_id`.
6. Show: One home is displayed at $3,150, because RentSFNow is the landlord, with links to both sites.

## Inspecting a refresh

The command `npm run refresh` performs steps 1 to 5 and prints a summary:

```
Craigslist: 1678
Rent.com: 777
...
4041 listings: 21 new, 4 with a new rent. 13 are gone.
3966 have a place on the map. Opened 27 for details.
Merged into 2712 homes.
```

The command `npm run test:live` verifies that every site can still be read. It does not modify your data.

## Adding a source

1. Create a file in `src/engine/sources/` that exports `fetch`. The functions `paginate` and `collect` in
   [`base.ts`](../src/engine/sources/base.ts) handle pagination and invalid listings.
2. Set `complete` to true only if the result contains every listing on the site. Otherwise, available homes will be marked
   as removed.
3. Add the source to `sources/index.ts` and to `PREFERENCE` in `search.ts`, which ranks sources by their proximity to the
   landlord.
4. If the individual pages of the site contain additional information, also export `details`.

## Known limitations

- Craigslist has more than 1,600 posts, and a refresh opens about 30 of them. The others are opened only when you view them.
  This mainly affects the scam classifier, which is more accurate when the full text is available.
- Craigslist authors position their own map markers, often approximately, so distances and neighborhoods can be inaccurate.
- The iPhone app and the web app run separate pipelines and do not share data.

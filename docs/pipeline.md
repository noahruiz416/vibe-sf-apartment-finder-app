# How the data pipeline works

A refresh turns about 30 websites into one list of homes. It takes around 45 seconds and runs entirely on your
iPhone or computer. There is no Vibe server in between.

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
  save -.->|what it saw last time| track
```

`refresh()` in [`refresh.ts`](../src/engine/refresh.ts) runs steps 1 to 5 in this order. Step 6 happens each time you
look at the app.

## 1. Collect

[`collect.ts`](../src/engine/collect.ts), [`sources/`](../src/engine/sources)

Every site is asked at the same time, but each one gets a single request at a time, a second apart. So the slowest
site decides how long a refresh takes, usually Rent.com with its 20 pages, or a site whose listings we open one by one.

Each site has its own file, which turns its pages into the same shape, `Raw` in [`model.ts`](../src/engine/model.ts).
One listing with odd data is skipped, and one site failing doesn't stop the others.

Search results leave things out. For Craigslist and RentSFNow, Vibe also opens listings one by one, for up to 30
seconds per site: the ones you saved, then suspiciously cheap ones, then the newest. The rest are opened when you look
at them. No listing is opened twice.

For Craigslist posts that have disappeared, it asks why. The page says whether the post was flagged or its author
deleted it, which [teaches the fake detector](../README.md#fake-listings).

## 2. Place

[`geocode.ts`](../src/engine/geocode.ts), [`geo.ts`](../src/engine/geo.ts)

Some sites give only a street address. The US Census turns all of those into coordinates in one request. The city's
own address book then looks for the ones the Census missed, mostly newer buildings. Answers are kept, so later
refreshes only ask about addresses that are new or still unknown.

Coordinates decide the neighborhood, using the city's map of 41 neighborhoods. Anything outside San Francisco is
dropped here. SpareRoom gives neither an address nor coordinates, so its rooms have a neighborhood but no pin.

## 3. Track

[`track.ts`](../src/engine/track.ts)

This compares what a site shows now with what it showed before:

| What happened | What Vibe does |
| --- | --- |
| A listing is new | Remembers when it first appeared |
| The rent changed | Adds it to the listing's price history |
| A listing is missing | Marks it gone once two full searches at least an hour apart miss it, or right away if Craigslist says it was removed |
| The search was cut short, or the site shuffles its pages, as Rentable does | Marks a listing gone 5 days after it was first missing |
| Less than half of the listings are left | Assumes the site had a problem, and also waits 5 days |
| Rents or bedroom counts are suddenly missing | Refuses the results and shows the site as failed |
| The site fails | Keeps its listings, and drops them once it has failed for 5 days |

Most of these rules exist because sites are unreliable. Apartment List sometimes leaves cards out of a page, and a
site that changes its layout looks just like one where everything was rented out.

## 4. Compare

[`enrich.ts`](../src/engine/enrich.ts), [`duplicates.ts`](../src/engine/duplicates.ts),
[`opendata.ts`](../src/engine/opendata.ts), [`buildings.ts`](../src/engine/buildings.ts)

First come the things no listing says: distance to BART and Muni, police reports within 400 meters, and the building's
age, size and open housing violations. The city's data is downloaded and kept, for 3 days if it changes often and up
to 90 if it doesn't.

Then listings of the same home get the same `group_id`. They must have the same type and number of bedrooms, and:

- **On two big-building sites** (Rent.com, Apartment List, Rentable, AvalonBay): the same street address. Rents are
  ignored, because some of these sites add fees.
- **On any other two sites**: the same address with rents within 2%, or the same rent within 60 meters.
- **Twice on one site**: the same rent and the same headline. On Craigslist, the same photo also counts, and so does the
  same pin with the same size or an unusual rent like $3,599.

Two addresses that name different units never match.

When in doubt they stay apart, because a duplicate is less harmful than a hidden home.

Last, each rent is compared with the median for homes of that type and size in the neighborhood, or in the whole city
if there are fewer than 8 nearby. Each home counts once, however many sites it's on.

## 5. Save

[`storage.ts`](../src/engine/storage.ts), [`server/storage.ts`](../server/storage.ts)

Everything is stored as JSON files, in the `data` folder on a computer or the app's private storage on the iPhone:

| File | What's in it |
| --- | --- |
| `state` | Every listing with its price history, how each site's last run went, and coordinates of known addresses |
| `details` | What the listings' own pages added |
| `trends` | The median rents of each day |
| `marks`, `reviews` | What you saved, hid, noted and called real or fake |
| `outcomes` | What became of old Craigslist posts |
| `neighborhoods`, `muni`, `incidents`, `parcels`, `cases` | Copies of the city's data |

Listings that are gone are deleted 60 days after they were last seen, unless you marked them. What you say
about a home is stored for every copy of it, so it stays when one site drops the listing. A file is always written
in full before it replaces the old one, so closing the app halfway through can't damage it.

## 6. Show

[`search.ts`](../src/engine/search.ts), [`trust.ts`](../src/engine/trust.ts), [`index.ts`](../src/engine/index.ts)

Listings with the same `group_id` become one card. It shows the copy closest to the landlord, with gaps filled in from
the others. Then the fake detector scores it, and your filters and sort order apply.

None of this is stored. A review therefore changes every score right away, without another refresh.

## An example

An invented one-bedroom at 100 Example St is on two sites:

1. **Collect:** Rent.com has it for $3,200 with coordinates. RentSFNow has "100 Example #4" for $3,150, without any.
2. **Place:** The Census finds the RentSFNow address. Both are in the Mission.
3. **Track:** Rent.com had it for $3,400 yesterday, so its history now has two prices. The RentSFNow one is new.
4. **Compare:** The addresses match and the rents are within 2%, so they're one home. The median one-bedroom in the
   Mission is $3,500, so it's 10% below typical.
5. **Save:** Both listings are stored, with the same `group_id`.
6. **Show:** You see one card for $3,150, because RentSFNow is the landlord, with links to both.

## Looking inside

`npm run refresh` runs steps 1 to 5 and prints something like this:

```
Craigslist: 1678
Rent.com: 777
...
4041 listings: 21 new, 4 with a new rent. 13 are gone.
3966 have a place on the map. Opened 27 for details.
Merged into 2712 homes.
```

`npm run test:live` checks that every site can still be read, without touching your data.

## Adding a source

1. Write a file in `src/engine/sources/` that exports `fetch`. `paginate` and `collect` in
   [`base.ts`](../src/engine/sources/base.ts) handle pages and bad listings.
2. Set `complete` to true only if the result is everything the site has. Otherwise homes that are still for rent get
   marked as gone.
3. Add it to `sources/index.ts`, and to `PREFERENCE` in `search.ts`, which ranks sources by how close they are to
   the landlord.
4. If the site can explain more on a listing's own page, also export `details`.

## Known gaps

- Craigslist has over 1,600 posts and a refresh opens about 30, so most are read only when you look at them. That
  matters most for the fake detector, which works better with the full text.
- Craigslist authors place their own pins, often only roughly, so distances and neighborhoods can be off.
- The iPhone and the computer each run their own pipeline and don't share anything.

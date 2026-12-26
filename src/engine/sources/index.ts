import * as apartmentlist from "./apartmentlist";
import * as appfolio from "./appfolio";
import * as avalonbay from "./avalonbay";
import type { Source } from "./base";
import * as craigslist from "./craigslist";
import * as dahlia from "./dahlia";
import * as rentdotcom from "./rentdotcom";
import * as rentable from "./rentable";
import * as roomies from "./roomies";
import * as spareroom from "./spareroom";

export const SOURCES: Source[] = [
  { name: "craigslist", label: "Craigslist", fetch: craigslist.fetch },
  { name: "dahlia", label: "DAHLIA (City of SF)", fetch: dahlia.fetch },
  { name: "appfolio", label: "Local property managers", fetch: appfolio.fetch },
  { name: "rentdotcom", label: "Rent.com", fetch: rentdotcom.fetch },
  { name: "apartmentlist", label: "Apartment List", fetch: apartmentlist.fetch },
  { name: "rentable", label: "Rentable", fetch: rentable.fetch },
  { name: "avalonbay", label: "AvalonBay and Equity", fetch: avalonbay.fetch },
  { name: "spareroom", label: "SpareRoom", fetch: spareroom.fetch },
  { name: "roomies", label: "Roomies", fetch: roomies.fetch },
];

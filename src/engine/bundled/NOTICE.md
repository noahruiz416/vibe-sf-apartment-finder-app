# Data in this folder

[`scripts/city-data.py`](../../../scripts/city-data.py) makes `places.json` and `transit.json`. The MIT license of Vibe does not cover them.

## places.json

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). It is a selection of named places from the San Francisco extract of [BBBike](https://download.bbbike.org/osm/bbbike/SanFrancisco/).

## transit.json

Average weekday morning timetables, derived from the published schedules of three agencies. Each grants a non-exclusive, limited and revocable right to use, reproduce and redistribute its data. The data comes as is, without a warranty.

- Muni: the license is in the [download](https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip) and asks for this notice:

  > Reproduced with permission granted by the City and County of San Francisco. The information has been provided by means of a nonexclusive, limited, and revocable license granted by the City and County of San Francisco.
  >
  > The City and County of San Francisco does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The City and County of San Francisco provides this information "as is," without warranty of any kind, express or implied, including but not limited to warranties of merchantability or fitness for a particular purpose, and assumes no responsibility for anyone's use of the information.

- BART: [license agreement](https://www.bart.gov/schedules/developers/developer-license-agreement)
- Caltrain: [license agreement](https://www.caltrain.com/developer-resources)

Vibe is not affiliated with or endorsed by these agencies.

## safety.json

Scores that [`scripts/safety.py`](../../../scripts/safety.py) works out from totals of seven datasets of the City of San Francisco: the [City Survey](https://data.sf.gov/d/nufj-bfbw), [police reports](https://data.sf.gov/d/wg3w-h783), [police calls](https://data.sf.gov/d/2zdj-bwza), [traffic crashes](https://data.sf.gov/d/ubvf-ztfx), [population](https://data.sf.gov/d/4qbq-hvtt), [neighborhoods](https://data.sf.gov/d/j2bu-swwd) and [smaller areas](https://data.sf.gov/d/gfpk-269f). The city marks the map of smaller areas as public domain, and publishes the others under the [Public Domain Dedication and License](https://opendatacommons.org/licenses/pddl/1-0/). The file holds no single report, call or answer. The score is Vibe's own, and the city does not endorse it.

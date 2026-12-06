# Crop profiles

The crop catalog supplies Plant Logs, crop setup, inventory suggestions, and Ask HyGrow’s seasonal checks. The web and API deployments each bundle a copy. Update both [app catalog](../Frontend/src/utils/cropProfiles.json) and [API catalog](../Backend/utils/cropProfiles.json) together. The frontend tests compare both copies and check every plant’s sensor keys and stage estimates.

| Crop | Default days | First or final estimated window |
| --- | ---: | --- |
| Fenugreek (Methi) | 25 | First cut |
| Lettuce (Salad Patta) | 42 | Harvest |
| Sweet Basil (Babui Tulsi) | 35 | First cut |
| Spinach (Palak) | 32 | Baby-leaf harvest |
| Tomato (Tamatar) | 85 | Harvest |
| Pepper (Shimla Mirch) | 90 | Harvest |
| Strawberry (Strawberi) | 70 | Harvest after transplanting |
| Cucumber (Kheera) | 58 | Harvest |
| Bok Choy (Pak Choi) | 42 | Harvest |
| Kale (Kale Saag) | 45 | First cut |
| Arugula (Taramira) | 30 | Baby-leaf harvest |
| Cilantro (Hara Dhania) | 40 | First cut |

Planting is day 1 in the crop’s saved time zone. The default methi profile moves through germination on days 1–5, seedling on days 6–9, leaf development on days 10–14, and leaf expansion on days 15–20. The first-cut window starts on day 21. Pick leaves based on their actual growth. The app scales timelines to the configured duration and stores each estimate with the sensor or observation date. Older records without a stage are filled when their cycle is read. Grower-recorded stages take precedence. Recording a harvest is a separate action.

Each profile defines air temperature, humidity, VPD, light intensity, reservoir level, solution temperature, pH, and TDS. A reading inside the optimal limits is normal. The interval between an optimal limit and its warning limit is a warning. A reading past the warning limit is critical. Reservoir level checks low water only. The light sensor checks low light during the day and excess light at night, up to its 3,500 lux limit. TDS presets use the 500 ppm per mS/cm scale. Match this scale to the meter. HyGrow derives a rough seasonal comparison band from the average of the profile’s day and night temperature limits.

The intermediate stage dates, humidity and VPD bands, and warning margins are adjustable HyGrow planning defaults. The grower’s conditions, cultivar, crop age at transplant, and measurement setup affect their suitability. The lux channel provides a light and dark check.

## Adjust targets for a device

Choose or change a crop from its device card in **Plant Logs**. Changing crops closes the previous cycle and keeps its records. **Add device** opens Manage Devices if there are no paired boards. Growth-stage labels are estimates based on the planting date and expected cycle length in the farm time zone.

Open **Settings → Sensor customization → Adjust thresholds** and choose a device. Select **Day** or **Night** and drag or enter the warning and optimal boundaries. **Use crop presets** loads both schedules for review before saving. A cycle without saved night limits uses crop presets at night for active air and light sensors and shares its day limits for the other channels. Reservoir level only warns for low water. The 0–3,500 lux channel checks for low daytime light and unexpected light at night. Use a PAR meter to assess plant-available light.

## Research references

- Fenugreek cutting and harvest timing. [Tamil Nadu Agricultural University](https://agritech.tnau.ac.in/horticulture/horti_spice%20crops_fenugreek.html)
- Hydroponic crop stages and days from planting or transplant. [Virginia Cooperative Extension](https://www.pubs.ext.vt.edu/content/pubs_ext_vt_edu/en/SPES/spes-466/spes-466.html) · [University of Kentucky](https://ccd.uky.edu/sites/default/files/2026-02/ccd-cp-63_hydrolettuce-updated_accessible.pdf)
- EC and pH guidance for the standard crops, including cucumber and pak choi. [Oklahoma State University Extension](https://extension.okstate.edu/fact-sheets/electrical-conductivity-and-ph-guide-for-hydroponics)
- Trial results for arugula, cilantro, and kale under specific nutrient conditions. [Arugula study](https://www.mdpi.com/2073-4395/11/7/1340) · [Cilantro study](https://www.mdpi.com/2077-0472/16/20/2269) · [Kale study](https://link.springer.com/article/10.1007/s42729-026-03750-3)
- Indian names for arugula and sweet basil. [India Flora Online](https://indiaflora-ces.iisc.ac.in/herbsheet.php?cat=13&id=4569) · [ICAR](https://www.icar.gov.in/sites/default/files/2022-06/Geographical-Indications-of-Plant-Species-in-ITKs-in-Agriculture.pdf#page=58)

## Catalog photo credits

- Cucumber, Stephen Ausmus for USDA Agricultural Research Service, public domain. The bundled asset uses the Commons thumbnail. [Original](https://commons.wikimedia.org/wiki/File:ARS_cucumber.jpg)
- Bok choy, Benjwong, public domain. [Original](https://commons.wikimedia.org/wiki/File:Bokchoy.jpg)
- Kale, Evan-Amos, CC0. The bundled asset uses the Commons thumbnail. [Original](https://commons.wikimedia.org/wiki/File:Kale-Bundle.jpg) · [License](https://creativecommons.org/publicdomain/zero/1.0/)
- Arugula, Eric Bear Albrecht, public domain. [Original](https://commons.wikimedia.org/wiki/File:Arugula.jpg)
- Cilantro, Bharathnallan, original image under CC BY-SA 4.0. [Original](https://commons.wikimedia.org/wiki/File:Coriander_plant.jpg) · [License](https://creativecommons.org/licenses/by-sa/4.0/)

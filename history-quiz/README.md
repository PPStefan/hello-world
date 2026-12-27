# Three Histories Quiz

A quiz on the histories of Zurich, the Netherlands and Brazil: five levels per place,
with the passage and timeline position shown after every answer.

The repository is public, so the book passages (`data/*.json`) are not committed.
Rebuild them from the three timeline exports (each folder holds `events.json` and `geo.json`):

    python3 -I build_data.py ZH_DIR NL_DIR BR_DIR

Then serve this folder with any static web server.

# Shortlist

A personal job board for product owner, product, project and program management, and nearby roles: remote anywhere in the US, or hybrid and on-site around Tampa Bay.

## Put it online (free, GitHub Pages)

1. Create a free GitHub account and a new **public** repository. Free hosting requires it to be public. It holds only the site code and job listings, never the resume.
2. Put this folder's files in the repository, including the hidden `.github` folder.
3. In the repository, open **Settings, Pages** and set **Source** to **GitHub Actions**.
4. Open **Actions, Update jobs and publish, Run workflow**. The site address appears when it finishes. After that it updates twice a day.

## Add local hybrid jobs (optional keys)

The open feeds are almost all remote. These two add Tampa Bay jobs:

- **Adzuna**: register at https://developer.adzuna.com for an app ID and key. It may ask for a payment card.
- **USAJOBS**: request a key at https://developer.usajobs.gov.

Add them under **Settings, Secrets and variables, Actions** as `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `USAJOBS_API_KEY` and `USAJOBS_EMAIL` (the email used to request the USAJOBS key).

## Install the autofill helper (Chrome on a computer)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select the `extension` folder.
3. On the Shortlist site, add the resume and details, click the extension, then **Load my details**.
4. On an application form, click the extension, then **Fill this form**. Check the answers, finish anything outlined in yellow, and submit.

It fills empty fields only. It skips demographic questions and never submits.

## What counts as stale

- Anything past its closing date is removed, whether the date comes from the feed or the posting text.
- Reposts are removed when the text gives a contract period that is over or a start date more than about two months past.
- Job board listings are dropped after 30 days.
- Jobs on a company's own board stay up to 60 days while still listed, with a note after 30.
- Jobs that disappear from their source disappear here at the next update.

## Change what it collects

Edit the title rules at the top of `collector/collect.py`, or the employers in `collector/companies.json`.

Run it locally with `python3 collector/collect.py`, then `python3 -m http.server 8765 --directory site`.

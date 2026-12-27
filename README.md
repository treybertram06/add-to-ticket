# Add to ticket

A Chrome and Firefox extension for repair shops that use RepairDesk. It adds a button to Amazon and AliExpress product pages that puts the part on a RepairDesk ticket as a special order, with its name, option, price and link filled in.

It suggests open tickets that match the listing. You can also search by customer name, phone number, ticket number or device. It never picks a ticket or buys anything for you.

This project is not made or endorsed by RepairDesk, Amazon or AliExpress.

**Status:** early. It works on a live RepairDesk store with Amazon and AliExpress. Try it on a test ticket first.

## Install

**Chrome** (121 or later)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.

**Firefox** (140 or later)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `manifest.json`. Firefox removes it when it closes.

## Connect it to RepairDesk

The settings page opens when you install the extension.

1. In RepairDesk, go to **Settings > Store > API Access > API Tokens**.
2. Create a token just for this extension. Allow only **Tickets: Update** and **Inventory: View**.
3. Paste it into the settings page and click **Save token**. **Check token** tests the saved one at any time.

Never put a token in a file in this folder. The extension needs RepairDesk's v2 API, which is not available to shops on a dedicated RepairDesk server.

## What gets saved

Each part is a special order with a name, quantity, link and supplier. The price goes in **Unit Cost** when the listing uses your shop's currency, and the panel asks for the cost when it doesn't. **Retail Price** stays 0, so the ticket total does not change. The option and your name (if you set one) go in the order note.

**Attached Parts.** The part goes under Attached Parts on the repair as Pending, like one added by hand. RepairDesk's API doc doesn't explain how to do this, so the extension compares the ticket before and after. If anything else changed, it says what and turns this off. The part is only added as a special order, with the reason shown, when the ticket is paid in full, has a deposit or has prices with tax included, or when the repair has a custom field or network filled in. You can turn this off in settings.

## Develop

There is no build step. After changing a file, click reload on the extension's card.

```
npm install
npm test
npm run lint
```

| File | Job |
| --- | --- |
| `src/readers.js` | Reads listings. Fix this when a shop changes its pages. |
| `src/aliexpress-page.js` | Finds the id of the chosen colour on AliExpress |
| `src/money.js` | Reads prices and currencies |
| `src/match.js` | Ranks tickets against a listing |
| `src/part.js` | Builds the request and spots duplicates |
| `src/attach.js` | Adds the part under Attached Parts and checks the ticket |
| `src/tickets.js` | Searches tickets |
| `src/vault.js` | Encrypts the saved token |
| `src/repairdesk.js` | Calls the RepairDesk API |
| `src/background.js` | Holds the token and answers the panel |
| `src/content.js` | Adds the button to the page |
| `ui/` | The panel and the settings page |

See [PRIVACY.md](PRIVACY.md) for what the extension does with data.

## Licence

[MIT with the Commons Clause](LICENSE). You can use, change and share this for free, including in a business, as long as you keep the copyright notice. You can't sell it, or sell a service whose value comes mainly from it. That limit means it is not "open source" in the official sense.

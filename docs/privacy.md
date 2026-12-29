**English** · [Русский](ru/privacy.md)

# Privacy and storage

Pinpeck has no account and no server on the internet. Notes stay on your computer until an agent reads them. What an agent does with a note depends on the agent: one with a cloud model sends what it reads to that model.

**A note can hold personal data and trade secrets.** Before you save, look through **Agent preview** in the panel and the **For the agent** view of each screenshot. If a note holds data about other people, the data protection law that applies to you covers it, for example the GDPR in the EU or Federal Law 152-FZ in Russia.

- [What an agent gets](#what-an-agent-gets)
- [What Pinpeck hides by itself](#what-pinpeck-hides-by-itself)
- [What a mask hides](#what-a-mask-hides)
- [Where notes are stored](#where-notes-are-stored)
- [Delete notes](#delete-notes)
- [Move the database](#move-the-database)
- [Access to sites and the network](#access-to-sites-and-the-network)

## What an agent gets

| Part of a note                             | How it is sent                                                                                                                                                                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your comment and numbered comments         | As you wrote them                                                                                                                                                                                                                                         |
| Recordings and their text                  | The text with the note, the sound on request                                                                                                                                                                                                              |
| Attached pictures and Figma layers         | On request, as they are, with the texts of the layers                                                                                                                                                                                                     |
| Screenshots                                | On request, with your drawings and masks. Everything else on the screen is visible                                                                                                                                                                        |
| Page address                               | **In full, with its parameters**                                                                                                                                                                                                                          |
| Page title, labels and texts of elements   | [With some parts hidden](#what-pinpeck-hides-by-itself)                                                                                                                                                                                                   |
| Edits on the page                          | The styles, the new place, your text and the text it replaced. [More about edits](#edits-on-the-page)                                                                                                                                                     |
| Selectors, `id`, `name`, test IDs, classes | As the page has them, unless a value looks like a random code. An `id` such as `ivan-petrov` is sent                                                                                                                                                      |
| Component files                            | On a development build, the path from a folder such as `src` or `components`, for example `src/cards/TaskCard.vue`. If your projects lie in a folder named `apps` or `packages`, for example, the path can start there and name folders above the project |
| Styles                                     | Computed values and CSS variables, except variables whose names mention a token, secret, password, key or user                                                                                                                                            |
| Actions between the states of a note       | Clicks, keys such as Enter, addresses without the values of parameters and names of fields. What you typed isn’t recorded                                                                                                                                 |
| Changes between the states of a note       | Elements that appeared, went away or changed, with their texts, classes and states such as `aria-expanded`, `disabled` or `data-state`, [with some parts hidden](#what-pinpeck-hides-by-itself)                                                           |

Of the attributes of elements, a note can hold `class`, `id`, `name`, `type`, `role`, `placeholder`, `alt`, `title`, `aria-label`, `href`, `src`, test IDs (`data-testid`, `data-test`, `data-cy`), `data-id`, `data-key`, `data-slot`, `data-component`, ARIA states, `data-state`, `disabled` and `open`. Pinpeck doesn’t send others, the values of form fields or inline styles. If the page shows a typed text as its own, that text is on the screenshot and can be in the list of changes.

Any program that runs under your account can read the notes, as an MCP client does. The database isn’t encrypted.

### Edits on the page

The agent gets your text as you typed it, but what Pinpeck hides in the replaced text stays hidden in yours. The replaced text comes [with some parts hidden](#what-pinpeck-hides-by-itself), and under a mask it isn’t sent.

If you moved an element, the agent also gets the element next to its new place: the label, the tag with its attributes and first words, and the selector. If the screenshot has a mask, only the name of the tag and the selector remain.

## What Pinpeck hides by itself

In the HTML and labels of elements, the replaced texts, the actions and changes between states, the page title and the text that **Copy note** copies, `…` stands in place of

- email addresses and links;
- phone numbers, also with spaces, brackets, hyphens and dashes;
- numbers of five digits and more, and parts that look like codes.

In the addresses of links and pictures (`href` and `src`), the values of parameters, codes and runs of ten digits or more are hidden. Dates such as `2026/05/12` stay. Of `mailto:` and `tel:` links only the scheme remains.

Texts and links inside editable text and inside elements marked `data-private` or `data-sensitive` are left out as a whole. You can mark such places in your own project.

The rule is a rough one:

- It also hides harmless numbers in texts, such as the date `12.05.2026`, the period `2020-2024` or the price `1 234 567`.
- It doesn’t recognize names, postal addresses or short order numbers. A code made only of lowercase letters can pass as a word.

The note on your computer keeps the page title and labels as they were, because Pinpeck finds the element again by its label. A label with an email address, a link or five digits in a row isn’t kept: the tag stands in its place.

## What a mask hides

A mask covers a place on both screenshots and on copies of the masked objects. If it touches a selected element, the agent doesn’t get the label, texts and links of that element. The label stays in the note on your computer. Pinpeck shows which elements are affected.

The agent still gets the tag of such an element with its classes, `id`, `name`, `type`, `role`, test IDs, `data-slot` and `data-component`. If the element has no class, `id` or test ID, the agent gets the tag of the closest ancestor that has one, with the same attributes. The test ID of an ancestor, the selector, the styles and the component files stay in the note too.

If an `id` says too much, for example `ivan-petrov`, clear the checkbox of the element under **Elements** to leave the element out. Then look for the `id` in **Agent preview**: the selectors of elements inside it can still contain it.

A saved note holds the cropped screenshot with the mask applied, not the original picture.

A mask doesn’t change

- your comment, or a text you typed on the page;
- the page title and address, selectors and styles;
- attached pictures and Figma layers;
- other states of the same note: mask each screenshot.

Cropping changes only the detail. The viewport screenshot stays whole.

## Where notes are stored

**In the tab.** Unsaved drawings, numbered comments and masks. A reload loses them.

**In the browser profile.** Drafts, notes that wait for the local service, and copies of notes. Once a day Pinpeck removes the copies that haven’t changed for seven days. When you open the list, it also removes the copies of notes that are no longer in the database. Drafts and waiting notes stay. The speech model is here too if you turned it on.

**On the computer.** Saved notes, screenshots, recordings and attachments are in an SQLite database, `notes.sqlite` in the `.pinpeck` folder of your user folder. To find a row or card among similar ones, a note also keeps checksums of its texts and those of its neighbors. Agents don’t get them, and a note with a masked screenshot has none.

While an editor is open, Pinpeck rewrites saved screenshots as smaller files with the same pixels, up to five notes a minute.

## Delete notes

When you delete a note or change its text, Pinpeck erases the previous contents from the database file. Of a deleted note only the ID, page address and time remain, so that agents learn about the deletion.

New notes reuse the freed space. To make the file smaller, close the Pinpeck editors and MCP clients, stop the server if you run one, and run the command for your installation:

```powershell
& "$env:LOCALAPPDATA\Pinpeck\current\Pinpeck.cmd" compact
```

```sh
# from source, in the pinpeck folder
node src/service/main.ts compact
```

If it fails, the notes stay as they were. The command doesn’t touch your own copies of the file or the data in the browser profile. If you moved the database, set `PINPECK_HOME` first.

## Move the database

The environment variable `PINPECK_HOME` names the folder of the database. Set it to the same value for Chrome, the MCP clients and the server, if you run one, then restart them. Pinpeck doesn’t move an existing database: copy the folder while nothing uses it.

## Access to sites and the network

The Pinpeck page script starts by itself only on `localhost` and `127.0.0.1`. On any other site Chrome gives it access to the tab when you click the icon or press a Pinpeck shortcut, until the tab goes to another site.

Chrome counts the **Pinpeck** pane in DevTools as access to all sites. This permission comes with the pane and cannot be turned off separately. Pinpeck reads the selected element only when you click **Add to selection** and the editor is open in the inspected tab.

The extension talks to the local service through Chrome (native messaging) with the Windows package, and through `127.0.0.1:43317` with a pairing key when you run from source. Two more requests go to the network:

- the speech model is downloaded from huggingface.co when you turn on **Write down what I say**;
- when you copy to Figma, the pictures in the selection can be requested again from their sites, without your cookies.

### What a site can see

The comment box beside the selection is part of the page. A site that catches key presses before everything else can see what you type in it. To prevent that, choose **Browser panel** in **Settings**, set **Comment box** to **In the panel** and write there.

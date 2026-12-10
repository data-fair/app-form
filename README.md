# @data-fair/app-form

A data-fair application to create forms with incremental datasets.

## Configuration (1.1+)

The application is **app-first**: the configuration describes the form itself, and the
application provisions the dataset that receives the answers.

- **Groupes et champs** : each group becomes a section of the form, each field a column of
  the dataset. A field is a label, a type (text, long text, number, integer, boolean, date,
  date-time, choice list, attachment), an optional description, a required flag and, for a
  choice list, its choices.
- **Jeu de données** : the dataset is a normal, standalone REST dataset. Select an existing
  one in the picker, or create one from the preview with **Créer le jeu de données**. The
  dataset stays visible in the datasets list: the answers are readable, exportable and
  reusable.
- **Appliquer au jeu de données** : edits are explicit. The preview reads the dataset schema,
  so the schema has to be applied before it changes. `POST /error` blocks the configuration
  validation while the changes are not applied.
- **Suppression d'un champ** : the deletion of a field or a group is confirmed in the
  application; the column and its answers are deleted only when the changes are applied.
- The technical key of a field is generated once from its label and then frozen: renaming a
  label never renames a dataset column.
- Advanced columns (calculated fields, extensions, unsupported types) are preserved by the
  application but are edited in the dataset structure editor.

The form runtime still reads the dataset safe schema: the dataset remains the source of
truth. A protected link created on the application gives anonymous visitors the
`readSafeSchema` and `createLine` operations through the application key.

A 1.0 configuration (a dataset picker without groups) is not migrated: the 1.1 application
detects it and starts a new dataset. The old dataset is left untouched.

## Setup

Install the dependencies:

```bash
npm install
```

## Development Server

Start the development server on `http://localhost:3000`

```bash
npm run dev
```

## Production

Build the application for production:

```bash
npm run build
```

Locally preview production build:

```bash
npm run preview
```

## Deployment

Simply publish the project on the global npm registry (you need to be member of the owner organization).

    npm version PATCH|MINOR|MAJOR
    npm publish
    git push && git push --tags

If the release is a bug fix and you don't want to wait 24h (the cache delay of jsdelivr), you can purge the cache for the index.html file of the minor version in the CDN:

    curl https://purge.jsdelivr.net/npm/@data-fair/app-form@0.1/dist/index.html

To publish a version for testing purposes you can tag it as a pre-release and publish it with the tag "staging".

    npm version prerelease --preid=staging
    npm publish --tag staging
    curl https://purge.jsdelivr.net/npm/@data-fair/app-form@staging/dist/index.html
    curl https://purge.jsdelivr.net/npm/@data-fair/app-form@staging/dist/config-schema.json
    git push && git push --tags

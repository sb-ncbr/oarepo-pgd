# Configuration

A model's semantic types and deposition profiles are YAML files next to the model, in `models/<model>/config/`:

- `semantic-types/` holds the semantic types: what a file can be, such as "Interview transcript". Each file is a list of types.
- `profiles/` holds the deposition profiles: which files a kind of dataset should contain. Each file is one profile.

Files ending in `.yaml` or `.yml` are read. A semantic type is defined once and can be used by several profiles. The configuration is read when the repository starts; see [Changing the configuration](#changing-the-configuration).

To keep the files elsewhere, name the directory: `pgd_preset(__file__, directory="deposition")` for a directory next to the model, or `pgd_preset("/path/to/configuration")` with the directory's path in place of `__file__`.

## Semantic types

```yaml
- id: interview-transcript
  label: Interview transcript
  definition: A written transcription of an interview session.
  uri: https://example.org/terms/interview-transcript
- id: interview-guide
  label: Interview guide
  definition: The questions or prompts used by the interviewer.
- id: other
  label: Other
  definition: A file that none of the other types describe.
  requires_description: true
  search_filter: false
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Identifier stored in the file annotations. Lowercase letters, digits, `-` and `_`, starting with a letter or digit. |
| `label` | yes | Name shown to depositors and readers. A [text](#texts-and-languages). |
| `definition` | yes | What the type means, shown with the type in the form. A text. |
| `uri` | no | The `http` or `https` address of a corresponding term in a vocabulary. The type's label links to it in the form's semantic definitions and on the record page. |
| `requires_description` | no | `true`: a file with this type needs a description. Useful for a catch-all type. Default `false`. |
| `search_filter` | no | `false`: the type is left out of the **File types** search filter. Default `true`. |

Where your community has a vocabulary with a corresponding term, give its `uri`. People and software outside the repository can then tell what the type means. Use the term's permanent identifier and try that it opens; the repository checks only that it starts with `http://` or `https://`.

## Profiles

```yaml
id: transcribed-interview
revision: "1.0"
dataset_category: Transcribed interview
semantic_types:
  - id: interview-transcript
    filename_patterns: ["interview.txt", "*transcript*.pdf"]
    formats: [txt, pdf]
  - id: interview-guide
    filename_patterns: ["*guide*.pdf"]
requirements:
  - id: transcripts
    label: Transcripts
    level: required
    min_files: 1
    semantic_types: [interview-transcript]
    help: Provide a written transcription of the interview.
  - id: guides
    label: Interview guides
    level: recommended
    min_files: 1
    semantic_types: [interview-guide]
    help: Add the questions or prompts used by the interviewer.
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Identifier stored with the draft or record. Same form as a semantic type's `id`. |
| `revision` | yes | Version of the profile, stored with the draft or record. Quote it, for example `"1.0"`, so YAML keeps it a text. |
| `dataset_category` | yes | Name of the profile in the selector, the **Dataset category** search filter and the record page. A text. |
| `semantic_types` | yes | The semantic types files may have under this profile, at least one. |
| `requirements` | yes | The file requirements; may be empty. |
| `based_on` | no | The `http` or `https` addresses, at least one, of the documents the profile is based on, such as a community's FAIR Implementation Profile, a deposition policy or a standard. The [configuration API](api.md#configuration) returns them. The form does not show them, and nothing checks that they open. A change needs no new `revision`. |

Each entry of `semantic_types` names a defined type and can add:

- `filename_patterns`: names that suggest the type for a newly uploaded file. See [Suggestions](#suggestions).
- `formats`: the file extensions the type accepts, such as `[txt, pdf]`. Only the end of the filename is compared; the content is not examined. A file with this type and another extension is an error, and the requirements do not count the file as this type. Without `formats`, any extension is accepted.
- `mime_types`: the MIME types the type accepts, such as `[audio/x-wav, audio/x-flac]`, compared with the one the repository stores for the file, `mimetype` in the API's file list. A file with this type and another MIME type is an error and does not count, as with `formats`. The two are independent, and a file must pass each one that is set. Invenio derives the MIME type from the filename unless the repository sets it. A repository that reads it from the content should do so before the upload completes, for example in a component added to `RDM_DRAFT_FILES_SERVICE_COMPONENTS`.
- `exclusive`: `true` if a file with this type cannot have any other type. A file with another type as well is an error, and the requirements do not count the file as this type. It does not limit the number of files; a requirement's `max_files` does.

## Requirements

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Identifier, unique within the profile. |
| `label` | yes | Name shown on the requirement card and in messages. A text. |
| `level` | yes | `required`, `recommended` or `optional`; see below. |
| `min_files` | yes | The number of matching files asked for. |
| `max_files` | no | The largest number of matching files allowed, at least 1. |
| `semantic_types` | yes | The types that count toward the requirement, at least one, each permitted by the profile. |
| `help` | no | Advice for the depositor, shown on the card and added to the message when too few files match. A text. |

The level says what a count below `min_files` means:

| Level | Below `min_files` | `min_files` must be |
|---|---|---|
| `required` | An error: the form marks the requirement red and publication is refused. | 0 or more |
| `recommended` | A notice: the form marks the requirement yellow and publication stays open. | at least 1 |
| `optional` | Nothing. | 0 |

A count above `max_files` is an error at every level.

A file counts toward a requirement when it has any of the requirement's types and passes this type's `formats`, `mime_types` and `exclusive`. A missing required description is an error, but the file counts. Each file counts once per requirement, also when it has several of its types; a file that counts as types of two requirements counts toward both. Where two types need separate files, make one of them `exclusive`. Only files whose upload has completed are counted.

## Suggestions

For each uploaded file without an annotation, the deposit form suggests a type from the selected profile's `filename_patterns`, also for files already on the draft when the form opens. The depositor can change or remove the suggestion before saving. Suggestions are made only in the form; the server stores what the form saves.

- A pattern matches the whole file name, ignoring case. `*` matches any characters; every other character matches itself.
- When several patterns match, the most specific wins: the one with the most characters besides `*`.
- When equally specific patterns of different types match, no type is suggested and the depositor chooses.

For example, with `*.pdf` for one type and `*guide*.pdf` for another, `interview-guide.pdf` gets the second type.

## Texts and languages

Labels, definitions, profile names and help texts are either one text, shown in every language, or a mapping of language codes to texts, shown in the reader's language. When the reader's language is missing, English is shown, and without English the first text given:

```yaml
- id: interview-transcript
  label: {en: Interview transcript, cs: Přepis rozhovoru}
  definition:
    en: A written transcription of an interview session.
    cs: Písemný přepis rozhovoru.
```

Language codes have two or three lowercase letters. In the short form `{en: ..., cs: ...}`, quote a text that contains a comma, or write the mapping on separate lines as for `definition` above; otherwise YAML splits the text and the repository refuses to start, naming the file.

## Checks at startup

The repository refuses to start with a configuration that has a mistake, and names the file and the field, for example:

```text
profiles/gromacs.yaml: requirement 'topology' is recommended, so min_files must be at least 1
```

It checks:

- that each file is valid YAML, without a key repeated in one mapping. A key may still override a value merged with `<<`.
- that each file can be read and is not empty;
- the fields and values described above;
- that semantic type, profile and requirement identifiers are not repeated;
- that a profile permits only defined types, and its requirements only permitted types;
- the `min_files` rule of each level, and that `max_files` is not below `min_files`;
- whether a deposit can fulfil each profile. This is a basic check: when other requirements together list all types of a required one, their `max_files` must add up to at least its `min_files`. With at most 1 photo and at most 2 notebooks, for example, a profile cannot require 4 files that are photos or notebooks. It does not cover every corner case, because finding all contradictions is a hard problem in general, and it does not take `exclusive` into account;
- that the model has a configuration directory and at least one profile, so deposits are never left unchecked.

The preset also refuses to start when the model or another package already defines `pgd_deposition_profile` or `pgd_file_annotations`, and names the field. A definition identical to the preset's, including its search filters, is accepted. The preset goes into a model's `presets` once.

## Changing the configuration

The configuration is read when the repository starts. After a change, restart the web and worker processes. The search filters' labels follow the configuration; the search index needs no rebuild.

Drafts and records store the profile's `id` and `revision` and the types' `id`s:

- Change a profile's `revision` when its requirements or permitted types change. A draft that selected an earlier revision is asked to select the profile again and review the file meanings before it can be published. Published records keep the revision they were published with.
- Editing a published record creates a draft, and publishing the change checks this draft against the current configuration, also when only the title changed. If the profile now requires another file, the change is refused. The files of a published record are locked. With OARepo's default settings, the owner can unlock them for 45 days; later, adding the file takes a new version of the record.
- To keep existing records editable, put stricter rules into a new profile with its own `id` and leave the old profile as it is. Depositors can then select either.
- Keep the `id`s of profiles and types that records use. A draft whose profile is no longer configured is asked to select a profile. On the record page, a type that is no longer configured is shown by its `id`.
- Never give the `id` of an existing type a new meaning. Types have no revision, so the files already annotated with it would change their meaning too. Define a new type instead.
- Keep every configuration you have used, semantic types included, for example as tags in a Git repository. The API and the record page use only the current one, so the rules and definitions behind an older record would otherwise be lost.

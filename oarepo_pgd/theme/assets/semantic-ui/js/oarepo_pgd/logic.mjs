// Form-side profile logic, without React or i18next so node can test it.
// checkDeposit mirrors oarepo_pgd/rules.py: keep its rules, codes, messages and
// their order in step with the server check.

function patternExpression(pattern) {
  const escaped = pattern.normalize().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${escaped}$`, "i");
}

/**
 * The key under which the repository stores a file the uploader lists as `name`.
 *
 * The uploader lists a file uploaded in the open form by the NFC form of its
 * name, which can differ from the stored key: a browser on macOS may send
 * "café.txt" with a separate accent. The last part of the file's own link is
 * the stored key; it is used when it is the same name in another Unicode form.
 * Files already on the draft are listed by their stored key, which may contain "/".
 */
export function storedKey(name, links) {
  if (!links?.self) return name;
  let key;
  try {
    // The path only: a link may carry a query or fragment.
    key = decodeURIComponent(new URL(links.self, "https://localhost").pathname.split("/").pop());
  } catch {
    return name;
  }
  return key && key !== name && key.normalize() === name.normalize() ? key : name;
}

/** The permitted type whose filename pattern matches most specifically, if exactly one does. */
export function suggestType(profile, key) {
  const matches = profile.semantic_types.flatMap((type) =>
    (type.filename_patterns ?? [])
      // Unicode forms of the same name match the same patterns.
      .filter((pattern) => patternExpression(pattern).test(key.normalize()))
      .map((pattern) => ({ type, score: pattern.normalize().replaceAll("*", "").length })),
  );
  if (!matches.length) return undefined;
  const best = Math.max(...matches.map((match) => match.score));
  const types = new Set(matches.filter((match) => match.score === best).map((match) => match.type.id));
  // Equally specific patterns of different types leave the choice to the depositor.
  return types.size === 1 ? [...types][0] : undefined;
}

/** The semantic types the profile permits or a listed file has, in their configured order. */
export function relevantTypes(semanticTypes, profile, annotations, keys) {
  // A file's first annotation, as in the file assignments and the check.
  const assigned = keys.flatMap((key) => annotations.find((item) => item.file_key === key)?.semantic_types ?? []);
  const relevant = new Set([...profile.semantic_types.map((type) => type.id), ...assigned]);
  return semanticTypes.filter((type) => relevant.has(type.id));
}

/** Compact file-count notation for a requirement: "1+", "2" or "1–3". */
export function countNotation({ min_files: minimum, max_files: maximum }) {
  if (maximum == null) return `${minimum}+`;
  if (minimum === maximum) return `${minimum}`;
  return `${minimum}–${maximum}`;
}

/**
 * How a requirement stands with `count` matching files: "unmet" blocks
 * publication (a required minimum not reached, or any maximum exceeded),
 * "advised" is a recommended minimum not reached, which publication ignores,
 * and "met" is everything else. The server's requirement_state is the same rule.
 */
export function requirementState(requirement, count) {
  const { level, min_files: minimum, max_files: maximum } = requirement;
  if (maximum != null && count > maximum) return "unmet";
  if (count >= minimum) return "met";
  if (level === "required") return "unmet";
  return level === "recommended" ? "advised" : "met";
}

/**
 * The profile to select for a draft that has none: the model's only profile.
 *
 * Returns { id, revision }, or null when the model has several profiles or the
 * draft already names one. A named profile that is outdated or gone stays as it
 * is: the depositor selects it again and reviews the file meanings.
 */
export function preselectedProfile(configuration, selected) {
  const profiles = configuration?.profiles ?? [];
  if (profiles.length !== 1 || selected?.id) return null;
  const [only] = profiles;
  return { id: only.id, revision: only.revision };
}

/**
 * Offer the preselection once per deposit form.
 *
 * Returns `offer(form, configuration, selected)`, which gives the profile to
 * select the first time it is called for `form` and null afterwards, also when
 * the draft had a profile then. `form` is an object that lives as long as the
 * form, such as its Redux store: tabbed forms unmount the files section when
 * the depositor leaves its tab, so a cleared selection must not be offered
 * again on return.
 */
export function profilePreselection(offered = new WeakSet()) {
  return (form, configuration, selected) => {
    if (offered.has(form)) return null;
    offered.add(form);
    return preselectedProfile(configuration, selected);
  };
}

/**
 * Check annotations against the selected profile.
 *
 * Returns { errors, counts, states }. Each error is
 * { code, key, requirement, message, params }: `code` is the stable code the
 * server's check also reports, `key` the file the error is about and
 * `requirement` the requirement's id (both null when not about one),
 * `message` a catalogue key whose English text is the key itself, and
 * `params` fills its {{placeholders}}. A `count` param selects the plural form.
 * `counts` and `states` are keyed by requirement id; see requirementState().
 * Render errors with errorText(). The codes and English texts must match
 * rules.py; the shared cases in tests/cases/rules.json check that.
 * `mimeTypes` maps file keys to the MIME types the repository stores, for
 * profiles that use mime_types.
 */
export function checkDeposit(configuration, metadata, fileKeys, mimeTypes = new Map()) {
  const errors = [];
  const counts = {};
  const states = {};
  const add = (code, key, message, params = {}, requirement = null) =>
    errors.push({ code, key, requirement, message, params });
  if (!configuration.profiles.length) return { errors, counts, states };

  const selected = metadata?.pgd_deposition_profile ?? {};
  const profile = configuration.profiles.find((item) => item.id === selected.id);
  if (!profile) {
    add("profile_missing", null, "Select a deposition profile.");
    return { errors, counts, states };
  }
  const name = profile.dataset_category;
  if (selected.revision !== profile.revision) {
    add("profile_changed", null, "{{profile}}: the profile has changed since it was selected. Select it again and review the file meanings.", { profile: name });
  }

  const types = new Map(configuration.semantic_types.map((item) => [item.id, item]));
  const permitted = new Map(profile.semantic_types.map((item) => [item.id, item]));
  const inventory = new Set(fileKeys);

  const annotations = new Map();
  for (const annotation of metadata?.pgd_file_annotations ?? []) {
    const key = annotation.file_key;
    // An annotation of a file that is not there is ignored, as on the server.
    if (!inventory.has(key)) continue;
    if (annotations.has(key)) add("annotation_repeated", key, "the file is annotated more than once. Keep one annotation.");
    else annotations.set(key, annotation);
  }

  // For each file, the types it counts with: those that do not refuse it.
  const counted = [];
  for (const key of [...inventory].sort()) {
    const annotation = annotations.get(key) ?? {};
    const assigned = annotation.semantic_types ?? [];
    if (!assigned.length) {
      add("meaning_missing", key, "select at least one file meaning.");
      continue;
    }
    if (new Set(assigned).size < assigned.length) add("meaning_repeated", key, "remove the repeated file meaning.");
    const accepting = [];
    counted.push(accepting);
    for (const typeId of new Set(assigned)) {
      const label = types.get(typeId)?.label ?? typeId;
      if (!permitted.has(typeId)) {
        add("meaning_not_in_profile", key, "{{label}} is not a file meaning in the {{profile}} profile.", { label, profile: name });
        continue;
      }
      const { formats, mime_types: accepted } = permitted.get(typeId);
      const mimeType = mimeTypes.get(key) || "application/octet-stream";
      const wrongFormat = formats?.length && !formats.some((suffix) => key.toLowerCase().endsWith(`.${suffix.toLowerCase()}`));
      const wrongMimeType = accepted?.length && !accepted.some((item) => item.toLowerCase() === mimeType.toLowerCase());
      if (wrongFormat) {
        add("format_not_accepted", key, "{{label}} accepts {{formats}} files.", { label, formats: formats.join(", ") });
      }
      if (wrongMimeType) {
        add("mime_type_not_accepted", key, "{{label}} accepts {{mime_types}}. This file is {{mime_type}}.",
          { label, mime_types: accepted.join(", "), mime_type: mimeType });
      }
      const notAlone = permitted.get(typeId).exclusive && new Set(assigned).size > 1;
      if (notAlone) add("meaning_not_alone", key, "{{label}} must be the file's only meaning.", { label });
      if (!wrongFormat && !wrongMimeType && !notAlone) accepting.push(typeId);
      if (types.get(typeId)?.requires_description && !(annotation.description ?? "").trim()) {
        add("description_missing", key, "{{label}} needs a description of what the file is.", { label });
      }
    }
  }

  for (const requirement of profile.requirements) {
    const matching = new Set(requirement.semantic_types);
    const found = counted.filter((accepting) => accepting.some((id) => matching.has(id))).length;
    counts[requirement.id] = found;
    states[requirement.id] = requirementState(requirement, found);
    const { label, min_files: minimum, max_files: maximum } = requirement;
    if (requirement.level === "required" && found < minimum) {
      // The help text is repository content, appended as written.
      add("too_few_files", null, "{{label}}: {{found}} of at least {{count}} file.",
        { label, found, count: minimum, help: requirement.help }, requirement.id);
    }
    if (maximum != null && found > maximum) {
      add("too_many_files", null, "{{label}}: {{found}} of at most {{count}} file. Remove or reassign the extra files.",
        { label, found, count: maximum }, requirement.id);
    }
  }
  return { errors, counts, states };
}

/**
 * The text of an error, rendered with `t(message, params)` (i18next's
 * signature). The requirement's help text is repository content, added as written.
 */
export function messageText(error, t) {
  const { help, ...params } = error.params ?? {};
  return [t(error.message, params), help].filter(Boolean).join(" ");
}

/** The error text prefixed with its file key, as the server reports it. */
export function errorText(error, t) {
  const text = messageText(error, t);
  return error.key == null ? text : `${error.key}: ${text}`;
}

/**
 * The single annotation update for an inventory change.
 *
 * Removes the annotations of files deleted in this session and adds a
 * filename suggestion for each completed file that has no annotation yet.
 * Every other annotation is kept as it is, including manual assignments and
 * annotations of files the draft does not have, which apply once a file of
 * that name is uploaded or imported. Returns `annotations`
 * itself when nothing changes, so the caller can skip the write.
 */
export function reconcileAnnotations(annotations, { deleted = [], keys = [], profile = null }) {
  const removed = new Set(deleted);
  const kept = annotations.filter((item) => !removed.has(item.file_key));
  const annotated = new Set(kept.map((item) => item.file_key));
  const suggestions = profile
    ? keys
        .filter((key) => !removed.has(key) && !annotated.has(key))
        .map((key) => ({ file_key: key, type: suggestType(profile, key) }))
        .filter((item) => item.type)
        .map(({ file_key, type }) => ({ file_key, semantic_types: [type] }))
    : [];
  if (kept.length === annotations.length && !suggestions.length) return annotations;
  return [...kept, ...suggestions];
}

/**
 * The annotations with one file's annotation changed.
 *
 * Merges `changes` into the file's first annotation, keeping its other fields
 * and its place in the list, and drops any later annotations of the same file,
 * so an edit also repairs a duplicate. A file without an annotation gets one.
 * The annotation always stays under `key`, whatever `changes` contains.
 */
export function updateAnnotation(annotations, key, changes) {
  const first = annotations.findIndex((item) => item.file_key === key);
  if (first < 0) return [...annotations, { ...changes, file_key: key }];
  return annotations.flatMap((item, index) => {
    if (item.file_key !== key) return [item];
    return index === first ? [{ ...item, ...changes, file_key: key }] : [];
  });
}

/**
 * The `onAnnotationChange(key, changes)` callback of the assignments table.
 *
 * Each edit starts from `current()`, the annotations as last written, so
 * several edits in one event, before the form re-renders, all apply.
 */
export function annotationEditor(current, write) {
  return (key, changes) => write(updateAnnotation(current(), key, changes));
}

/** The errors for one file, each distinct message once, with a stable key for rendering. */
export function fileAlerts(errors, key) {
  const alerts = new Map();
  for (const error of errors) {
    if (error.key !== key) continue;
    const id = `${error.message}|${JSON.stringify(error.params ?? {})}`;
    if (!alerts.has(id)) alerts.set(id, { id, error });
  }
  return [...alerts.values()];
}

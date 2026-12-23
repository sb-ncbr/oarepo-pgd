import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { useFormikContext } from "formik";
import { useStore } from "react-redux";
import Overridable from "react-overridable";
import { buildUID } from "react-searchkit";
import { Message } from "semantic-ui-react";
import { useFormConfig } from "@js/oarepo_ui/forms";
import { useDepositionCheck } from "./hooks";
import { t } from "@translations/oarepo_pgd";
import { FileAssignments } from "./FileAssignments";
import { annotationEditor, profilePreselection, reconcileAnnotations, relevantTypes } from "./logic.mjs";
import { ProfileSelector } from "./ProfileSelector";
import { RequirementCards } from "./RequirementCards";
import { SemanticDefinitions } from "./SemanticDefinitions";

// Shared by every form on the page; each form is remembered by its Redux store.
const offerProfile = profilePreselection();

/**
 * Files section with profile selection, requirement cards and file meanings around the host's uploader.
 */
export function ProfileFields({ record, children }) {
  const { setFieldValue } = useFormikContext();
  const store = useStore();
  const { overridableIdPrefix } = useFormConfig();
  const uid = (part) => buildUID(overridableIdPrefix, `ProfileFields.${part}`);
  const { configuration, metadata, filesEnabled, present, keys, result } = useDepositionCheck(record);
  const selected = metadata.pgd_deposition_profile;
  const annotations = metadata.pgd_file_annotations ?? [];
  const profile = configuration?.profiles.find(
    (item) => item.id === selected?.id && item.revision === selected?.revision,
  );
  // The form's values change only on its next render, so writes also go to a
  // ref; successive edits in one event then build on each other.
  const latest = useRef(annotations);
  latest.current = annotations;
  const setAnnotations = (value) => {
    latest.current = value;
    setFieldValue("metadata.pgd_file_annotations", value);
  };
  const onAnnotationChange = annotationEditor(() => latest.current, setAnnotations);

  // One owner for automatic annotation changes: drop annotations of files
  // deleted in this session and suggest meanings for new uploads, as one write.
  // Annotations of files the draft never had in this session stay; they apply
  // once a file of that name arrives, for example when a new version imports
  // the previous version's files.
  const seen = useRef(new Set());
  useEffect(() => {
    const deleted = [...seen.current].filter((key) => !present.has(key));
    keys.forEach((key) => seen.current.add(key));
    deleted.forEach((key) => seen.current.delete(key));
    const next = reconcileAnnotations(latest.current, { deleted, keys, profile });
    if (next !== latest.current) setAnnotations(next);
  }, [[...present].join("\0"), keys.join("\0"), annotations, profile]);

  // Profile controls only for a record with files and a model with profiles.
  const controls = filesEnabled && configuration?.profiles.length > 0;

  // A model with one profile: select it once the controls are shown, if the
  // draft has none. Once per form, not per mount of this section, so a
  // depositor who clears it and comes back to the tab is not overruled.
  useEffect(() => {
    if (!controls) return;
    const choice = offerProfile(store, configuration, selected);
    if (choice) setFieldValue("metadata.pgd_deposition_profile", choice);
  }, [controls]);
  const types = new Map((configuration?.semantic_types ?? []).map((type) => [type.id, type]));

  // The uploader in its own overridable. A replacement of the body gets this
  // element and places it, since the host's uploader is not the plugin's to rebuild.
  const uploaderSlot = (
    <Overridable id={uid("Uploader")}>
      <>{children}</>
    </Overridable>
  );

  // What a replacement of the body needs.
  const bodyProps = {
    uploader: uploaderSlot,
    configuration,
    profile,
    selected,
    types,
    counts: result.counts,
    errors: result.errors,
    keys,
    annotations,
    onAnnotationChange,
  };

  // One tree for every state, with the uploader always in the same place:
  // switching a record to metadata-only and back must not remount the
  // uploader, which would drop files selected but not yet uploading.
  return (
    <section className="profile-guided">
      <Overridable id={uid("Body")} {...bodyProps}>
        <>
          {controls && (
            <>
              <h2>{t("Describe files with a profile")}</h2>
              <p>{t("Choose a deposition profile, upload your files, and review their meanings. You can save your draft and continue later.")}</p>
              <Overridable id={uid("ProfileSelector")}>
                <ProfileSelector
                  profiles={configuration.profiles}
                  value={profile?.id ?? ""}
                  onChange={(value) => {
                    const choice = configuration.profiles.find((item) => item.id === value);
                    setFieldValue("metadata.pgd_deposition_profile", choice ? { id: choice.id, revision: choice.revision } : {});
                  }}
                />
              </Overridable>
              {selected?.id && !profile && (
                <Message negative role="alert">
                  {t("This draft uses a profile version that is no longer available. Select a profile and review the file meanings.")}
                </Message>
              )}
              {profile && (
                <Overridable id={uid("RequirementCards")}>
                  <RequirementCards profile={profile} types={types} counts={result.counts}
                    uid={(part) => uid(`RequirementCards.${part}`)} />
                </Overridable>
              )}
              <h3 className="rel-mt-2">{t("Upload files")}</h3>
            </>
          )}
          {filesEnabled && !configuration && (
            <Message negative role="alert">
              {t("The deposition profiles are missing from this form's configuration, so file requirements cannot be checked.")}
            </Message>
          )}
          {uploaderSlot}
          {controls && profile && (
            <>
              <Overridable id={uid("FileAssignments")}>
                <FileAssignments configuration={configuration} profile={profile} types={types} keys={keys}
                  annotations={annotations} errors={result.errors}
                  onAnnotationChange={onAnnotationChange}
                  uid={(part) => uid(`FileAssignments.${part}`)} />
              </Overridable>
              <Overridable id={uid("SemanticDefinitions")}>
                <SemanticDefinitions semanticTypes={relevantTypes(configuration.semantic_types, profile, annotations, keys)} />
              </Overridable>
            </>
          )}
        </>
      </Overridable>
    </section>
  );
}

ProfileFields.propTypes = {
  record: PropTypes.object,
  children: PropTypes.node.isRequired,
};

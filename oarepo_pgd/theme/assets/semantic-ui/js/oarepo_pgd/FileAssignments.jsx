import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import Overridable from "react-overridable";
import { Button, Form, Message, Table } from "semantic-ui-react";
import { t } from "@translations/oarepo_pgd";
import { fileAlerts, messageText } from "./logic.mjs";

const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The file name in its collapsing column: as wide as the name, up to a cap, so a
 * usual name stays on one line and only a long one wraps, at any character.
 */
const FILE_NAME = { display: "inline-block", width: "max-content", maxWidth: "14em", overflowWrap: "anywhere" };

/** The id of the hidden definition of one semantic type. */
const definitionId = (typeId) => `pgd-type-definition-${typeId}`;

/**
 * The description field of one file: a textarea, so a longer description wraps
 * in the narrow column instead of being cut off.
 *
 * Typing is kept in local state and written to the form on blur.
 * This way typing the description doesn't redraw the whole tab,
 * which takes about 30ms.
 */
function DescriptionInput({ value, describe, htmlFor, labelledBy, onCommit }) {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);
  return (
    <Form.TextArea
      id={htmlFor}
      rows={2}
      aria-labelledby={labelledBy}
      value={draft}
      aria-required={describe ? "true" : undefined}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== (value ?? "")) onCommit(draft);
      }}
    />
  );
}

DescriptionInput.propTypes = {
  value: PropTypes.string,
  describe: PropTypes.bool,
  htmlFor: PropTypes.string.isRequired,
  labelledBy: PropTypes.string,
  onCommit: PropTypes.func.isRequired,
};

export function FileAssignments({ configuration, profile, types, keys, annotations, errors, onAnnotationChange, uid }) {
  const permitted = new Set(profile.semantic_types.map((type) => type.id));
  const itemUid = uid ?? ((part) => `FileAssignments.${part}`);

  return (
    <>
      <h3 className="rel-mt-2">{t("File assignments")}</h3>
      <p>{t("Review the suggested meanings for each file and change them if needed.")}</p>
      {!keys.length ? <p>{t("No completed uploads yet.")}</p> : (
        <Table celled>
          <caption className="sr-only">{t("Description and meanings of each uploaded file")}</caption>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell scope="col" collapsing>{t("File")}</Table.HeaderCell>
              <Table.HeaderCell scope="col">{t("Description")}</Table.HeaderCell>
              <Table.HeaderCell scope="col">{t("Semantic types")}</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {keys.map((key, index) => {
              const annotation = annotations.find((item) => item.file_key === key) ?? {};
              const assigned = annotation.semantic_types ?? [];
              const describe = assigned.some((id) => types.get(id)?.requires_description);
              const alerts = fileAlerts(errors, key);
              return (
                <Overridable id={itemUid(`item.${key}`)} key={key} fileKey={key}
                  annotation={annotation} assigned={assigned} alerts={alerts} types={types}
                  configuration={configuration} permitted={permitted}
                  onAnnotationChange={onAnnotationChange} index={index}>
                  <Table.Row>
                    {/* File names are not valid ids; the row number names the cell. */}
                    <Table.Cell id={`file-name-${index}`}>
                      <span style={FILE_NAME}>{key}</span>
                    </Table.Cell>
                    <Table.Cell className="text-break">
                      <label className="text-muted font-weight-normal" id={`file-description-label-${index}`}
                        htmlFor={`file-description-${index}`}>
                        {describe ? t("Description (required)") : t("Description (optional)")}
                      </label>
                      <DescriptionInput
                        value={annotation.description}
                        describe={describe}
                        htmlFor={`file-description-${index}`}
                        // The same label on every row tells the rows apart only with the file's name before it.
                        labelledBy={`file-name-${index} file-description-label-${index}`}
                        // A file without an annotation gets one on the first commit.
                        onCommit={(description) => onAnnotationChange(key, { description })}
                      />
                      {alerts.length > 0 && (
                        <Message negative size="small" role="alert">
                          <Message.List>
                            {alerts.map(({ id, error }) => (
                              <Message.Item key={id}>{sentence(messageText(error, t))}</Message.Item>
                            ))}
                          </Message.List>
                        </Message>
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      <div role="group" aria-label={t("{{file}} semantic types", { file: key })}>
                        {configuration.semantic_types
                          .filter((type) => permitted.has(type.id) || assigned.includes(type.id))
                          .map((type) => (
                            // A toggle button reports its state through aria-pressed.
                            <Button key={type.id} type="button" size="small" compact toggle className="mb-5"
                              aria-describedby={type.definition ? definitionId(type.id) : undefined}
                              title={type.definition}
                              active={assigned.includes(type.id)}
                              onClick={() => onAnnotationChange(key, {
                                semantic_types: assigned.includes(type.id)
                                  ? assigned.filter((id) => id !== type.id)
                                  : [...assigned, type.id],
                              })}>
                              {permitted.has(type.id) ? type.label : t("{{label}} (unsupported)", { label: type.label })}
                            </Button>
                          ))}
                        {assigned.filter((id) => !types.has(id)).map((id) => (
                          <Button key={id} type="button" size="small" compact basic negative className="mb-5"
                            onClick={() => onAnnotationChange(key, { semantic_types: assigned.filter((other) => other !== id) })}>
                            {t("Remove unknown type: {{type}}", { type: id })}
                          </Button>
                        ))}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                </Overridable>
              );
            })}
          </Table.Body>
        </Table>
      )}
      {/* Hidden from everyone and only referenced by the buttons' aria-describedby,
          which reads a hidden element too. Visually hidden text would be read out
          a second time on its own, just before the visible definitions. */}
      <span hidden>
        {configuration.semantic_types
          .filter((type) => type.definition)
          .map((type) => (
            <span key={type.id} id={definitionId(type.id)}>{type.definition}</span>
          ))}
      </span>
    </>
  );
}

FileAssignments.propTypes = {
  configuration: PropTypes.object.isRequired,
  profile: PropTypes.object.isRequired,
  types: PropTypes.instanceOf(Map).isRequired,
  keys: PropTypes.arrayOf(PropTypes.string).isRequired,
  annotations: PropTypes.array.isRequired,
  errors: PropTypes.array.isRequired,
  onAnnotationChange: PropTypes.func.isRequired,
  uid: PropTypes.func,
};

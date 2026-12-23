import React from "react";
import PropTypes from "prop-types";
import Overridable from "react-overridable";
import { Card, Icon, Label } from "semantic-ui-react";
import { t } from "@translations/oarepo_pgd";
import { countNotation, requirementState } from "./logic.mjs";

const CARD_COLOR = { unmet: "red", advised: "yellow" };

/**
 * The selected profile's requirements as cards, with the current file count of each.
 */
export function RequirementCards({ profile, types, counts, uid }) {
  const required = profile.requirements.filter((requirement) => requirement.level === "required");
  const met = required.filter((requirement) => requirementState(requirement, counts[requirement.id] ?? 0) === "met").length;
  const itemUid = uid ?? ((part) => `RequirementCards.${part}`);
  return (
    <>
      <h3 className="rel-mt-2">{t("File requirements")}</h3>
      {/* The cards show this to the eye; a screen reader hears it when an assignment changes it. */}
      <p role="status" className="sr-only">
        {t("{{met}}/{{total}} required file counts met", { met, total: required.length })}
      </p>
      <Card.Group>
        {profile.requirements.map((requirement) => {
          const total = counts[requirement.id] ?? 0;
          const state = requirementState(requirement, total);
          return (
            <Overridable id={itemUid(`item.${requirement.id}`)} key={requirement.id}
              requirement={requirement} total={total} state={state} types={types}>
              <Card color={CARD_COLOR[state]}>
                <Card.Content>
                  <Card.Header>{requirement.label}</Card.Header>
                  {requirement.level === "recommended" && <Card.Meta>{t("Recommended")}</Card.Meta>}
                  {requirement.help && <Card.Description>{requirement.help}</Card.Description>}
                </Card.Content>
                <Card.Content>
                  <Card.Meta>{t("Files")}</Card.Meta>
                  <Label.Group>
                    {requirement.semantic_types.map((id) => (
                      <Label key={id} title={types.get(id)?.definition}>{types.get(id)?.label ?? id}</Label>
                    ))}
                    <Label basic title={t("Number of files: {{range}}", { range: countNotation(requirement) })}>
                      {countNotation(requirement)}
                    </Label>
                  </Label.Group>
                  {requirement.semantic_types.length > 1 && (
                    <Card.Meta>{t("Files with any of these meanings count toward this requirement.")}</Card.Meta>
                  )}
                </Card.Content>
                <Card.Content extra>
                  {state === "met" && (
                    <Icon name="check" color="green" role="img"
                      aria-label={t("File-count requirement satisfied")} aria-hidden={false} title={t("File-count requirement satisfied")} />
                  )}
                  {state === "unmet" && (
                    <Icon name="warning circle" color="red" role="img"
                      aria-label={t("File-count requirement not met")} aria-hidden={false} title={t("File-count requirement not met")} />
                  )}
                  {state === "advised" && (
                    <Icon name="info circle" color="yellow" role="img"
                      aria-label={t("Recommended files are missing")} aria-hidden={false} title={t("Recommended files are missing")} />
                  )}
                  {t("{{count}} distinct file matching", { count: total })}
                </Card.Content>
              </Card>
            </Overridable>
          );
        })}
      </Card.Group>
    </>
  );
}

RequirementCards.propTypes = {
  profile: PropTypes.object.isRequired,
  types: PropTypes.instanceOf(Map).isRequired,
  counts: PropTypes.object.isRequired,
  uid: PropTypes.func,
};

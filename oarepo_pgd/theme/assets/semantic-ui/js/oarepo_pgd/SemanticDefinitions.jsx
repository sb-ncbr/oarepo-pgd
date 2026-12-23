import React from "react";
import PropTypes from "prop-types";
import { t } from "@translations/oarepo_pgd";

/**
 * The definitions of the given semantic types, folded away by default.
 *
 * A type with a `uri` links to it, in a new tab so unsaved changes in the form stay.
 */
export function SemanticDefinitions({ semanticTypes }) {
  return (
    <details className="rel-mt-1 rel-mb-1">
      <summary>{t("Semantic definitions")}</summary>
      {semanticTypes.map((type) => (
        <p key={type.id}>
          <strong>
            {type.uri ? <a href={type.uri} target="_blank" rel="noopener noreferrer">{type.label}</a> : type.label}:{" "}
          </strong>
          {type.definition}
        </p>
      ))}
    </details>
  );
}

SemanticDefinitions.propTypes = {
  semanticTypes: PropTypes.array.isRequired,
};

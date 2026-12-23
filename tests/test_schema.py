from types import SimpleNamespace

import marshmallow
import pytest
from marshmallow import fields
from marshmallow_utils.context import context_schema

from oarepo_pgd import schema
from oarepo_pgd.profiles import Configuration
from oarepo_pgd.schema import completed_files, profile_schema_mixin

ANNOTATIONS = [{"file_key": "interview.wav", "semantic_types": ["interview-recording"]}]


class RecordSchema(profile_schema_mixin(Configuration()), marshmallow.Schema):
    metadata = fields.Dict()


class Record(dict):
    is_draft = False


class Draft(Record):
    is_draft = True


def dump(allowed_actions, record_cls=Record, record_in_context=True):
    record = record_cls(metadata={"title": "Interview", "pgd_file_annotations": ANNOTATIONS})
    context = {"field_permission_check": lambda action: action in allowed_actions}
    if record_in_context:
        context["record"] = record
    token = context_schema.set(context)
    try:
        return RecordSchema().dump(record)
    finally:
        context_schema.reset(token)


@pytest.mark.parametrize(("record_cls", "action"), [(Record, "read_files"), (Draft, "draft_read_files")])
def test_annotations_shown_to_users_who_may_read_the_files(record_cls, action):
    assert dump({action}, record_cls)["metadata"]["pgd_file_annotations"] == ANNOTATIONS


@pytest.mark.parametrize(("record_cls", "other_action"), [(Record, "draft_read_files"), (Draft, "read_files")])
def test_annotations_hidden_from_users_who_may_not_read_the_files(record_cls, other_action):
    assert dump({other_action}, record_cls)["metadata"] == {"title": "Interview"}


def test_without_a_record_in_the_context_the_permission_of_published_records_decides():
    assert "pgd_file_annotations" in dump({"read_files"}, record_in_context=False)["metadata"]
    assert "pgd_file_annotations" not in dump({"draft_read_files"}, record_in_context=False)["metadata"]


def draft_with_uploads(monkeypatch, statuses):
    """A draft whose files have the given transfer statuses, as RDM's transfer registry reports them."""
    draft = SimpleNamespace(files=SimpleNamespace(enabled=True, entries={
        key: SimpleNamespace(key=key, file=SimpleNamespace(mimetype="audio/x-wav")) for key in statuses
    }))
    service = object()
    monkeypatch.setattr(schema, "current_runtime", SimpleNamespace(get_file_service_for_record=lambda record: service))

    def get_transfer(record, file_record, file_service):
        assert record is draft and file_service is service
        return SimpleNamespace(status=statuses[file_record.key])

    monkeypatch.setattr(schema, "current_transfer_registry", SimpleNamespace(get_transfer=get_transfer))
    return draft


def test_only_completed_uploads_count(monkeypatch):
    statuses = {"done.wav": "completed", "uploading.wav": "pending", "broken.wav": "failed"}
    draft = draft_with_uploads(monkeypatch, statuses)
    assert completed_files(draft) == {"done.wav": "audio/x-wav"}


def test_a_file_without_a_stored_type_is_unknown_binary_data(monkeypatch):
    draft = draft_with_uploads(monkeypatch, {"linked.wav": "completed"})
    draft.files.entries["linked.wav"].file = None
    assert completed_files(draft) == {"linked.wav": "application/octet-stream"}


def test_the_check_sees_the_completed_uploads_only(monkeypatch):
    draft = draft_with_uploads(monkeypatch, {"done.wav": "completed", "uploading.wav": "pending"})
    seen = []
    monkeypatch.setattr(schema, "check_deposit", lambda metadata, keys, configuration: seen.extend(keys) or [])
    token = context_schema.set({"record": draft})
    try:
        RecordSchema().load({"metadata": {}})
    finally:
        context_schema.reset(token)
    assert seen == ["done.wav"]

from pathlib import Path

import pytest
import yaml

from oarepo_pgd.config import ConfigurationError, UniqueKeyLoader, load_configuration, parse_configuration
from oarepo_pgd.profiles import Configuration

TEST_CONFIG = Path(__file__).parent / "config"

TYPES = [
    {"id": "site-photo", "label": "Site photo", "definition": "A photograph taken at the study site."},
    {"id": "field-notebook", "label": "Field notebook", "definition": "Notes written during fieldwork."},
]


def profile(**changes):
    data = {
        "id": "survey",
        "revision": "1",
        "dataset_category": "Survey",
        "semantic_types": [{"id": "site-photo"}, {"id": "field-notebook"}],
        "requirements": [
            {"id": "photos", "label": "Photos", "level": "required", "min_files": 1, "semantic_types": ["site-photo"]},
        ],
    }
    return {**data, **changes}


def write(directory, types=TYPES, profiles=None):
    profiles = (profile(),) if profiles is None else profiles
    (directory / "semantic-types").mkdir()
    (directory / "profiles").mkdir()
    (directory / "semantic-types" / "types.yaml").write_text(yaml.safe_dump(types))
    for index, item in enumerate(profiles):
        (directory / "profiles" / f"profile-{index}.yaml").write_text(yaml.safe_dump(item))
    return directory


def problems(directory):
    with pytest.raises(ConfigurationError) as error:
        load_configuration(directory)
    return str(error.value)


def test_loads_all_files_in_name_order():
    configuration = load_configuration(TEST_CONFIG)
    assert [item.id for item in configuration.semantic_types] == ["site-photo", "field-notebook", "other"]
    assert [item.id for item in configuration.profiles] == ["field-survey", "photo-only"]


def test_yml_files_are_read_with_yaml_files_in_name_order(tmp_path):
    write(tmp_path, profiles=[])
    (tmp_path / "profiles" / "b.yaml").write_text(yaml.safe_dump(profile(id="second")))
    (tmp_path / "profiles" / "a.yml").write_text(yaml.safe_dump(profile(id="first")))
    (tmp_path / "profiles" / "notes.txt").write_text("not configuration")
    (tmp_path / "profiles" / ".yaml").write_text(yaml.safe_dump(profile(id="nameless")))
    assert [item.id for item in load_configuration(tmp_path).profiles] == ["nameless", "first", "second"]


def test_a_file_that_cannot_be_read_is_reported_with_the_other_problems(tmp_path):
    write(tmp_path, profiles=[profile(min_file=1)])
    (tmp_path / "profiles" / "latin-1.yaml").write_bytes("dataset_category: Pr\xfczkum\n".encode("latin-1"))
    (tmp_path / "profiles" / "folder.yml").mkdir()
    text = problems(tmp_path)
    assert "profiles/latin-1.yaml: file: The file cannot be read:" in text
    assert "profiles/folder.yml: file: The file cannot be read:" in text
    assert "profiles/profile-0.yaml: min_file: Unknown field." in text


def test_a_repeated_key_is_reported_with_its_line(tmp_path):
    write(tmp_path)
    # A second requirements key would otherwise silently drop the required photos.
    (tmp_path / "profiles" / "repeated.yaml").write_text(yaml.safe_dump(profile(id="repeated")) + "requirements: []\n")
    (tmp_path / "semantic-types" / "nested.yaml").write_text(
        "- id: map\n  label: Map\n  definition: A map.\n  label: Plan\n"
    )
    text = problems(tmp_path)
    lines = (tmp_path / "profiles" / "repeated.yaml").read_text().splitlines()
    assert f"profiles/repeated.yaml: line {len(lines)}: the key 'requirements' appears more than once" in text
    assert "semantic-types/nested.yaml: line 4: the key 'label' appears more than once" in text


def test_a_key_may_override_a_merged_value(tmp_path):
    write(tmp_path, types=[])
    (tmp_path / "semantic-types" / "types.yaml").write_text(
        "- &photo {id: site-photo, label: Site photo, definition: A photograph.}\n"
        "- <<: *photo\n  id: field-notebook\n  label: Field notebook\n"
    )
    assert [item.id for item in load_configuration(tmp_path).semantic_types] == ["site-photo", "field-notebook"]


def yaml_problem(text):
    with pytest.raises(yaml.YAMLError) as error:
        yaml.load(text, Loader=UniqueKeyLoader)
    return str(error.value)


def test_a_repeated_key_inside_a_merged_mapping_is_reported():
    assert "line 2: the key 'requirements' appears more than once" in yaml_problem(
        "a:\n  <<: {requirements: [photo], requirements: []}\n"
    )


def test_a_second_merge_key_is_reported():
    assert "line 5: the key '<<' appears more than once" in yaml_problem(
        "x: &x {a: 1}\ny: &y {b: 2}\nz:\n  <<: *x\n  <<: *y\n"
    )


def test_an_override_stays_valid_when_its_mapping_is_merged_and_reused():
    # PyYAML rewrites a merged mapping in place; the check sees the mapping as written.
    text = "base: &base {en: Photos, cs: Fotky}\nfirst:\n  <<: &label {<<: *base, en: Pictures}\nsecond: *label\n"
    loaded = yaml.load(text, Loader=UniqueKeyLoader)
    assert loaded["first"] == loaded["second"] == {"en": "Pictures", "cs": "Fotky"}


def test_a_folder_that_cannot_be_listed_is_reported(tmp_path, monkeypatch):
    write(tmp_path)
    listing = Path.iterdir

    def iterdir(path):
        if path.name == "profiles":
            raise PermissionError(13, "Permission denied", str(path))
        return listing(path)

    monkeypatch.setattr(Path, "iterdir", iterdir)
    assert "profiles: folder: The folder cannot be read: [Errno 13] Permission denied" in problems(tmp_path)


def test_a_file_in_place_of_a_folder_is_reported(tmp_path):
    write(tmp_path, profiles=[])
    (tmp_path / "profiles").rmdir()
    (tmp_path / "profiles").write_text("")
    assert "profiles: folder: The folder cannot be read:" in problems(tmp_path)


def test_missing_folders_give_an_empty_configuration(tmp_path):
    assert load_configuration(tmp_path) == Configuration()


def test_reports_problems_from_every_file(tmp_path):
    write(tmp_path, profiles=[profile(min_file=1)])
    (tmp_path / "profiles" / "broken.yaml").write_text("id: [unclosed\n")
    text = problems(tmp_path)
    assert "profiles/broken.yaml:" in text
    assert "profiles/profile-0.yaml: min_file: Unknown field." in text


def test_names_the_place_of_a_problem(tmp_path):
    requirement = {"id": "Photos", "label": {"en": ""}, "level": "mandatory", "min_files": "1", "semantic_types": []}
    types = [{"id": "site-photo", "label": "Site photo"}, "site-photo"]
    text = problems(write(tmp_path, types=types, profiles=[profile(requirements=[requirement], revision=1)]))
    assert "semantic-types/types.yaml: 0.definition: Missing data for required field." in text
    assert "semantic-types/types.yaml: 1: Invalid input type." in text
    assert "profiles/profile-0.yaml: revision: Not a valid string." in text
    assert "profiles/profile-0.yaml: requirements.0.id: Must start with a lowercase letter or a digit" in text
    assert "profiles/profile-0.yaml: requirements.0.label: Must be a non-empty text or a mapping" in text
    assert "profiles/profile-0.yaml: requirements.0.level: Must be one of: required, recommended, optional." in text
    assert "profiles/profile-0.yaml: requirements.0.min_files: Must be a whole number of at least 0." in text
    assert "profiles/profile-0.yaml: requirements.0.semantic_types: Shorter than minimum length 1." in text


def test_a_file_of_the_wrong_shape_is_reported(tmp_path):
    write(tmp_path)
    (tmp_path / "semantic-types" / "empty.yaml").write_text("")
    (tmp_path / "semantic-types" / "set.yaml").write_text("!!set {}\n")
    (tmp_path / "semantic-types" / "mapping.yaml").write_text("id: site-photo\n")
    (tmp_path / "profiles" / "list.yaml").write_text("- id: survey\n")
    text = problems(tmp_path)
    assert "semantic-types/empty.yaml: file: The file is empty." in text
    assert "semantic-types/set.yaml: file: Not a valid list." in text
    assert "semantic-types/mapping.yaml: file: Not a valid list." in text
    assert "profiles/list.yaml: file: Invalid input type." in text


def test_texts_in_several_languages_and_flags_are_accepted(tmp_path):
    types = [{"id": "site-photo", "label": {"en": "Site photo", "cs": "Fotografie"}, "definition": "A photo.",
              "uri": "https://example.org/photo", "requires_description": True, "search_filter": False},
             TYPES[1]]
    configuration = load_configuration(write(tmp_path, types=types))
    assert configuration.semantic_type("site-photo").requires_description is True
    assert configuration.semantic_type("site-photo").search_filter is False
    assert configuration.semantic_type("field-notebook").search_filter is True
    # As plain data, an entry keeps what the YAML set and leaves out the defaults.
    assert configuration.to_dict()["semantic_types"] == types
    assert configuration.to_dict()["profiles"] == [profile()]


def test_a_permitted_type_may_be_exclusive(tmp_path):
    exclusive = profile(semantic_types=[{"id": "site-photo", "exclusive": True}, {"id": "field-notebook"}])
    configuration = load_configuration(write(tmp_path, profiles=[exclusive]))
    assert [item.exclusive for item in configuration.profile("survey").semantic_types] == [True, False]
    assert configuration.to_dict()["profiles"] == [exclusive]


def test_exclusive_must_be_true_or_false(tmp_path):
    invalid = profile(semantic_types=[{"id": "site-photo", "exclusive": "yes"}, {"id": "field-notebook"}])
    text = problems(write(tmp_path, profiles=[invalid]))
    assert "profiles/profile-0.yaml: semantic_types.0.exclusive: Must be true or false." in text


def with_mime_types(value):
    return profile(semantic_types=[{"id": "site-photo", "mime_types": value}, {"id": "field-notebook"}])


def test_a_permitted_type_may_list_mime_types(tmp_path):
    accepted = with_mime_types(["image/jpeg", "application/vnd.hdfgroup.hdf5"])
    configuration = load_configuration(write(tmp_path, profiles=[accepted]))
    assert configuration.to_dict()["profiles"] == [accepted]


def test_mime_types_must_be_a_list_of_mime_types(tmp_path):
    refused = ("jpg", "image/*", "image/jpeg,", "image/jpeg\n", "text/plain; charset=utf-8")
    text = problems(write(tmp_path, profiles=[with_mime_types(list(refused)), with_mime_types([])]))
    problem = "Must be a MIME type such as audio/x-wav."
    for index in range(len(refused)):
        assert f"profiles/profile-0.yaml: semantic_types.0.mime_types.{index}: {problem}" in text
    assert "profiles/profile-1.yaml: semantic_types.0.mime_types: Shorter than minimum length 1." in text


def test_a_profile_may_name_the_documents_it_is_based_on(tmp_path):
    based = profile(based_on=["https://example.org/policy", "http://example.org/fip"])
    configuration = load_configuration(write(tmp_path, profiles=[based]))
    assert configuration.to_dict()["profiles"] == [based]


def test_based_on_must_be_a_list_of_addresses(tmp_path):
    invalid = [profile(based_on=value) for value in (["our policy"], [], "https://example.org/policy")]
    text = problems(write(tmp_path, profiles=invalid))
    assert "profiles/profile-0.yaml: based_on.0: Must be an http or https address." in text
    assert "profiles/profile-1.yaml: based_on: Shorter than minimum length 1." in text
    assert "profiles/profile-2.yaml: based_on: Not a valid list." in text


def test_reports_duplicate_and_undefined_types(tmp_path):
    second = profile(semantic_types=[{"id": "site-photo"}, {"id": "site-photo"}, {"id": "drone-video"}])
    text = problems(write(tmp_path, types=TYPES + TYPES[:1], profiles=[profile(), second]))
    assert "semantic type 'site-photo' is already defined in semantic-types/types.yaml" in text
    assert "profile 'survey' is already defined in profiles/profile-0.yaml" in text
    assert "permits semantic type 'drone-video', which is not defined" in text
    assert "permits semantic type 'site-photo' more than once" in text


def test_reports_requirement_problems(tmp_path):
    requirements = [
        {"id": "photos", "label": "Photos", "level": "required", "min_files": 3, "max_files": 2,
         "semantic_types": ["site-photo"]},
        {"id": "photos", "label": "Photos again", "level": "optional", "min_files": 1,
         "semantic_types": ["drone-video"]},
        {"id": "notes", "label": "Notes", "level": "recommended", "min_files": 0,
         "semantic_types": ["field-notebook"]},
    ]
    text = problems(write(tmp_path, profiles=[profile(requirements=requirements)]))
    assert "requirement 'photos' is defined more than once" in text
    assert "requirement 'photos' has max_files below min_files" in text
    assert "requirement 'photos' is optional, so min_files must be 0" in text
    assert "requirement 'notes' is recommended, so min_files must be at least 1" in text
    assert "requirement 'photos' uses semantic type 'drone-video', which the profile does not permit" in text


def requirement(id, level, min_files, max_files=None, types=("site-photo",)):
    data = {"id": id, "label": id, "level": level, "min_files": min_files, "semantic_types": list(types)}
    return data if max_files is None else {**data, "max_files": max_files}


BOTH = ["site-photo", "field-notebook"]


@pytest.mark.parametrize(("requirements", "message"), [
    (
        [requirement("photos", "required", 2), requirement("cover", "optional", 0, max_files=1)],
        "requirement 'photos' needs at least 2 files, but at most 1 can match because of 'cover' (max_files: 1)",
    ),
    # Every photo also counts toward "few".
    (
        [requirement("photos", "required", 2), requirement("few", "optional", 0, max_files=1, types=BOTH)],
        "requirement 'photos' needs at least 2 files, but at most 1 can match because of 'few' (max_files: 1)",
    ),
    # Every file of "all" is a photo or a notebook, and the lower limit on photos decides.
    (
        [
            requirement("all", "required", 4, types=BOTH),
            requirement("photos", "optional", 0, max_files=3),
            requirement("cover", "optional", 0, max_files=1),
            # A maximum counts at every level.
            requirement("notes", "required", 1, max_files=2, types=["field-notebook"]),
        ],
        "requirement 'all' needs at least 4 files, but at most 3 can match because of "
        "'cover' (max_files: 1), 'notes' (max_files: 2)",
    ),
    # "some" covers both types with fewer files than one limit for each type.
    (
        [
            requirement("all", "required", 4, types=BOTH),
            requirement("photos", "optional", 0, max_files=1),
            requirement("notes", "optional", 0, max_files=2, types=["field-notebook"]),
            requirement("some", "recommended", 1, max_files=2, types=BOTH),
        ],
        "requirement 'all' needs at least 4 files, but at most 2 can match because of 'some' (max_files: 2)",
    ),
])
def test_requirements_no_deposit_can_meet_together_are_reported(tmp_path, requirements, message):
    assert message in problems(write(tmp_path, profiles=[profile(requirements=requirements)]))


def test_limits_that_share_a_type_are_added_up(tmp_path):
    types = [*TYPES, {"id": "sketch", "label": "Sketch", "definition": "A drawing made at the study site."}]
    requirements = [
        requirement("all", "required", 3, types=[*BOTH, "sketch"]),
        requirement("first", "optional", 0, max_files=1, types=BOTH),
        requirement("second", "optional", 0, max_files=1, types=["field-notebook", "sketch"]),
    ]
    permitted = [{"id": item["id"]} for item in types]
    text = problems(write(tmp_path, types, [profile(semantic_types=permitted, requirements=requirements)]))
    assert text.count("\n") == 1  # the heading and this problem only
    assert (
        "requirement 'all' needs at least 3 files, but at most 2 can match because of "
        "'first' (max_files: 1), 'second' (max_files: 1)"
    ) in text


@pytest.mark.parametrize("requirements", [
    # A recommended minimum is only a notice.
    [requirement("photos", "recommended", 2), requirement("cover", "optional", 0, max_files=1)],
    # The second file can be a notebook, which the limit on photos does not count.
    [
        requirement("all", "required", 2, types=BOTH),
        requirement("cover", "optional", 0, max_files=1),
    ],
    # One file can be both a photo and a notebook.
    [
        requirement("photos", "required", 1),
        requirement("notes", "required", 1, types=["field-notebook"]),
        requirement("all", "optional", 0, max_files=1, types=BOTH),
    ],
    # One photo and two notebooks.
    [
        requirement("all", "required", 3, types=BOTH),
        requirement("cover", "optional", 0, max_files=1),
        requirement("notes", "optional", 0, max_files=2, types=["field-notebook"]),
    ],
    # Different meanings count different files.
    [requirement("photos", "required", 2), requirement("notes", "optional", 0, max_files=1, types=["field-notebook"])],
    # Counts that a deposit can meet together.
    [requirement("photos", "required", 1), requirement("cover", "optional", 0, max_files=1)],
])
def test_requirements_a_deposit_can_meet_together_are_accepted(tmp_path, requirements):
    load_configuration(write(tmp_path, profiles=[profile(requirements=requirements)]))


@pytest.mark.parametrize("value", [True, 1.0, 1.5, "1", -1])
def test_a_file_count_must_be_a_whole_number(tmp_path, value):
    requirements = [requirement("photos", "required", value)]
    text = problems(write(tmp_path, profiles=[profile(requirements=requirements)]))
    assert "requirements.0.min_files: Must be a whole number of at least 0." in text


def test_values_of_other_yaml_types_are_refused(tmp_path):
    write(tmp_path)
    (tmp_path / "semantic-types" / "binary.yaml").write_text(
        "- {id: !!binary cGhvdG9z, label: Photos, definition: Photos.}\n"
    )
    (tmp_path / "profiles" / "set.yaml").write_text(yaml.safe_dump(profile(id="sets")).replace(
        "semantic_types:\n  - site-photo", "semantic_types: !!set {site-photo: null}"
    ))
    text = problems(tmp_path)
    assert "semantic-types/binary.yaml: 0.id: Not a valid string." in text
    assert "profiles/set.yaml: requirements.0.semantic_types: Not a valid list." in text


def test_plain_data_gives_the_same_configuration_as_the_files(tmp_path):
    data = {"semantic_types": TYPES, "profiles": [profile()]}
    assert parse_configuration(data) == load_configuration(write(tmp_path))


@pytest.mark.parametrize(
    ("data", "problem"),
    [
        ({"semantic_types": [], "profiles": {}}, "profiles: Not a valid list."),
        ({"semantic_types": []}, "profiles: Missing data for required field."),
        ({"semantic_types": [], "profiles": None}, "profiles: Field may not be null."),
        ({"semantic_types": "site-photo", "profiles": []}, "semantic_types: Not a valid list."),
        ([], "file: Invalid input type."),
        ({"semantic_types": TYPES, "profiles": [profile(level="required")]}, "profiles.0.level: Unknown field."),
        ({"semantic_types": TYPES[:1], "profiles": [profile()]}, "semantic type 'field-notebook', which is not"),
    ],
)
def test_malformed_plain_data_is_refused(data, problem):
    with pytest.raises(ConfigurationError, match=problem):
        parse_configuration(data)

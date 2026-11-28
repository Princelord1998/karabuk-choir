import io
import os
import unittest

from docx import Document

from docx_markers import check_template, fill_markers


TEMPLATE = os.path.join(os.path.dirname(__file__), "template_markers.docx")


class MarkerTemplateTests(unittest.TestCase):
    def test_configured_template_is_valid(self):
        names, problems = check_template(TEMPLATE)
        self.assertTrue(names)
        self.assertEqual(problems, [])

    def test_empty_sections_are_removed_as_a_whole(self):
        data, _ = fill_markers(
            TEMPLATE,
            [{"section": "Kyrie", "title": "Kyrie de test", "verses": []}],
            "2026-11-29",
            "Communauté de test",
            "remove",
        )
        document = Document(io.BytesIO(data))
        text = "\n".join(paragraph.text for paragraph in document.paragraphs)

        self.assertIn("KYRIE DE TEST", text)
        self.assertNotIn("GloRia:", text)
        self.assertNotIn("PRIÈRE UNIVERSELLE:", text)
        self.assertNotIn("[[", text)

    def test_verses_have_spacing_between_paragraphs(self):
        data, _ = fill_markers(
            TEMPLATE,
            [
                {
                    "section": "Entrée",
                    "title": "Entrée de test",
                    "verses": [
                        {"kind": "refrain", "verseNo": None, "text": "Refrain entrée"},
                        {"kind": "verse", "verseNo": 1, "text": "Premier couplet entrée"},
                        {"kind": "verse", "verseNo": 2, "text": "Deuxième couplet entrée"},
                    ],
                },
                {
                    "section": "Kyrie",
                    "title": "Kyrie de test",
                    "verses": [
                        {"kind": "verse", "verseNo": 1, "text": "Premier couplet kyrie"},
                        {"kind": "verse", "verseNo": 2, "text": "Deuxième couplet kyrie"},
                    ],
                },
                {
                    "section": "Gloria",
                    "title": "Gloria de test",
                    "verses": [
                        {"kind": "verse", "verseNo": 1, "text": "Premier couplet gloria"},
                        {"kind": "verse", "verseNo": 2, "text": "Deuxième couplet gloria"},
                    ],
                },
            ],
            "2026-11-29",
            "Communauté de test",
            "remove",
        )
        document = Document(io.BytesIO(data))
        verse_paragraphs = [
            paragraph
            for paragraph in document.paragraphs
            if paragraph.text in {
                "1. Premier couplet entrée",
                "2. Deuxième couplet entrée",
                "1. Premier couplet kyrie",
                "2. Deuxième couplet kyrie",
                "1. Premier couplet gloria",
                "2. Deuxième couplet gloria",
            }
        ]

        self.assertEqual(len(verse_paragraphs), 6)
        self.assertTrue(all(paragraph.paragraph_format.space_after.pt == 6 for paragraph in verse_paragraphs))
        paragraphs = document.paragraphs
        last_kyrie_verse = next(i for i, paragraph in enumerate(paragraphs) if paragraph.text == "2. Deuxième couplet kyrie")
        gloria_heading = next(i for i, paragraph in enumerate(paragraphs) if "GLORIA DE TEST" in paragraph.text)
        self.assertEqual(gloria_heading, last_kyrie_verse + 1)
        refrain_index = next(i for i, paragraph in enumerate(paragraphs) if paragraph.text == "Refrain entrée")
        first_verse_index = next(i for i, paragraph in enumerate(paragraphs) if paragraph.text == "1. Premier couplet entrée")
        self.assertEqual(first_verse_index, refrain_index + 2)
        self.assertEqual(paragraphs[refrain_index + 1].text, "")

    def test_missing_refrain_or_verses_leave_no_blank_paragraphs(self):
        data, _ = fill_markers(
            TEMPLATE,
            [
                {"section": "Kyrie", "title": "Kyrie sans paroles", "verses": []},
                {
                    "section": "Gloria",
                    "title": "Gloria sans couplets",
                    "verses": [{"kind": "refrain", "verseNo": None, "text": "Gloire à Dieu"}],
                },
                {
                    "section": "Sanctus",
                    "title": "Sanctus sans refrain",
                    "verses": [{"kind": "verse", "verseNo": 1, "text": "Saint, saint, saint"}],
                },
            ],
            "2026-11-29",
            "Communauté de test",
            "remove",
        )
        paragraphs = Document(io.BytesIO(data)).paragraphs
        texts = [paragraph.text for paragraph in paragraphs]
        kyrie = next(i for i, text in enumerate(texts) if "KYRIE SANS PAROLES" in text)
        gloria = next(i for i, text in enumerate(texts) if "GLORIA SANS COUPLETS" in text)
        gloria_refrain = texts.index("Gloire à Dieu")
        sanctus = next(i for i, text in enumerate(texts) if "SANCTUS SANS REFRAIN" in text)
        sanctus_verse = texts.index("Saint, saint, saint")

        self.assertEqual(gloria, kyrie + 1)
        self.assertEqual(sanctus, gloria_refrain + 1)
        self.assertFalse(any(not text.strip() for text in texts[kyrie + 1:gloria]))
        self.assertFalse(any(not text.strip() for text in texts[gloria_refrain + 1:sanctus]))
        self.assertEqual(sanctus_verse, sanctus + 1)

    def test_marker_template_remains_unchanged(self):
        with open(TEMPLATE, "rb") as source:
            original = source.read()
        fill_markers(TEMPLATE, [], "2026-11-29", "Communauté de test", "remove")
        with open(TEMPLATE, "rb") as source:
            self.assertEqual(source.read(), original)


if __name__ == "__main__":
    unittest.main()

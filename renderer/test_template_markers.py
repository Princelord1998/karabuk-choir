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
                        {"kind": "verse", "verseNo": 1, "text": "Premier couplet"},
                        {"kind": "verse", "verseNo": 2, "text": "Deuxième couplet"},
                    ],
                },
                {
                    "section": "Kyrie",
                    "title": "Kyrie de test",
                    "verses": [
                        {"kind": "verse", "verseNo": 1, "text": "Premier couplet"},
                        {"kind": "verse", "verseNo": 2, "text": "Deuxième couplet"},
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
            if paragraph.text in {"1. Premier couplet", "2. Deuxième couplet"}
        ]

        self.assertEqual(len(verse_paragraphs), 4)
        self.assertTrue(all(paragraph.paragraph_format.space_after.pt == 6 for paragraph in verse_paragraphs))

    def test_marker_template_remains_unchanged(self):
        with open(TEMPLATE, "rb") as source:
            original = source.read()
        fill_markers(TEMPLATE, [], "2026-11-29", "Communauté de test", "remove")
        with open(TEMPLATE, "rb") as source:
            self.assertEqual(source.read(), original)


if __name__ == "__main__":
    unittest.main()

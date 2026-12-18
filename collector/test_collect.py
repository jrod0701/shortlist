import unittest
from datetime import timedelta

from collect import ADJACENT, CORE, NOW, PRODUCT, closing, gig_type, hourly, job, pay, place, reposted


class Rules(unittest.TestCase):
    def test_place(self):
        for args, want in {
            ("Remote - US",): ("remote", False), ("Remote",): ("remote", True), ("United States", True): ("remote", False),
            ("Remote, California, United States, AMER",): None, ("Remote - Canada",): None, ("London, UK",): None,
            ("Remote - Texas",): None, ("Remote - AZ; Remote - FL",): ("remote", False), ("Remote, Florida",): ("remote", False),
            ("Tampa, FL",): ("onsite", False), ("Hybrid - Tampa, FL",): ("hybrid", False), ("Austin, TX",): None,
            ("San Francisco; Remote",): ("remote", True), ("Germany", True): None, ("Brandon, Manitoba",): None,
        }.items():
            self.assertEqual(place(*args), want, args)

    def test_titles(self):
        for t in ("Senior Project Manager", "Technical Program Manager", "Project Coordinator", "Scrum Master", "Director, Program Management",
                  "IT Project Lead", "PMO Analyst"):
            self.assertTrue(CORE.search(t), t)
        for t in ("Implementation Specialist", "Chief of Staff", "Business Analyst II"):
            self.assertTrue(ADJACENT.search(t) and not CORE.search(t), t)
        for t in ("Product Owner", "Senior Product Manager, Payments", "Technical Product Manager", "Product Owner / Program Manager"):
            self.assertTrue(PRODUCT.search(t), t)
        for t in ("Product Marketing Manager", "Product Designer", "Production Manager"):
            self.assertFalse(PRODUCT.search(t), t)
        for t in ("Software Engineer", "Account Executive", "Product Designer", "Investment Portfolio Manager"):
            self.assertFalse(CORE.search(t) or ADJACENT.search(t), t)

    def test_pay(self):
        self.assertEqual(pay("range is $90,000 - $110,500 a year"), [90000, 110500])
        self.assertEqual(pay("$80k to $95k"), [80000, 95000])
        self.assertIsNone(pay("a $10 - $20 gift card"))

    def test_gigs(self):
        self.assertEqual(gig_type("Contractor", "Project Manager"), "Contract")
        self.assertEqual(gig_type("part_time", "Project Manager"), "Part-time")
        self.assertEqual(gig_type("Full Time", "PM - 8 Month Contract"), "Contract")
        self.assertIsNone(gig_type("Full Time", "Contract Operations Manager"))
        self.assertEqual(hourly("pays $45 - $60 per hour"), [45, 60])

    def test_stale(self):
        def make(source="Himalayas", age=1, **kw):
            return job(source, "Project Manager", "Acme", "https://x.co", "US", kw.pop("desc", ""), (NOW - timedelta(days=age)).isoformat(), remote=True, **kw)
        self.assertTrue(make())
        self.assertIsNone(make(age=40))
        self.assertTrue(make("Company site", 40))
        self.assertIsNone(make("Company site", 70))
        self.assertIsNone(make(closes=(NOW - timedelta(days=2)).isoformat()))
        self.assertIsNone(make(desc="Application deadline: January 5, 2025"))
        self.assertEqual(closing("Apply by March 3rd, 2031").date().isoformat(), "2031-03-03")
        self.assertIsNone(closing("Meets deadlines set on March 3, 2025"))

    def test_reposted(self):
        self.assertTrue(reposted("Contract Date: \ufeff12/12/2022 to 06/30/2023"))
        self.assertTrue(reposted("Anticipated start date: March 2024"))
        self.assertFalse(reposted("Contract: January 2027 - June 2031"))
        self.assertFalse(reposted("The company was founded in March 2015. Start date: January 4, 2031"))


if __name__ == "__main__":
    unittest.main()

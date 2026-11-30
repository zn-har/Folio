"""Run Folio's real FastAPI application with a local Resend stand-in."""
import json
import os
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import uvicorn

from backend import integrations
from backend.core import db_connection, initialize
from backend.main import app


def mock_email(to, subject, text, key):
    with Path(os.environ["TEST_EMAIL_LOG"]).open("a", encoding="utf-8") as mail:
        mail.write(json.dumps({"to": [to], "subject": subject, "text": text, "key": key}) + "\n")
    return True


class PaymentReminderTest(unittest.TestCase):
    def test_retry_and_three_day_cadence(self):
        initialize()
        with closing(db_connection()) as db:
            db.executescript("""INSERT INTO clients(id,name,created_at) VALUES('a','Acme','2030-01-01');
                INSERT INTO clients(id,name,created_at,archived) VALUES('b','Archived','2030-01-01',1);""")
            db.executemany("""INSERT INTO payments(id,client_id,label,amount,due_date,paid_on,position,created_at)
                VALUES(?,?,?,100,?,?,1,'2030-01-01')""",
                [(key, client, key, due, paid) for key, client, due, paid in [
                    ("due", "a", "2030-03-12", None), ("archived", "b", "2030-03-12", None),
                    ("paid", "a", "2030-03-12", "2030-03-11"), ("undated", "a", None, None),
                    ("future", "a", "2030-04-01", None)]])
            sent = []
            for today, success in [("2030-03-12", False), ("2030-03-12", True), ("2030-03-12", True),
                                   ("2030-03-14", True), ("2030-03-15", True)]:
                def deliver(to, subject, message, key):
                    sent.append((to, subject, key))
                    return success
                integrations.remind_payments(db, today, "owner@example.test", deliver)
            db.execute("UPDATE payments SET paid_on = '2030-03-15' WHERE id = 'due'")
            integrations.remind_payments(db, "2030-03-18", "owner@example.test", deliver)
        self.assertEqual([mail[1] for mail in sent], ["Payment due today · Acme", "Payment due today · Acme", "Payment overdue · Acme"])
        self.assertEqual(sent[0][2], sent[1][2])
        self.assertTrue(all(mail[0] == "owner@example.test" for mail in sent))


if __name__ == "__main__":
    with patch.object(integrations, "send_email", mock_email), patch.object(integrations, "reminder_loop", lambda stop: stop.wait()):
        uvicorn.run(app, host="127.0.0.1", port=int(os.environ["PORT"]))

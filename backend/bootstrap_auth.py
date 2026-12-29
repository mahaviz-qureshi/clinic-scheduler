"""
One-time CLI tool to create or reset an Admin account with Argon2id hashing.
Run locally:
    .\venv\Scripts\python.exe -m backend.bootstrap_auth --email admin@clinic.pk --name "Clinic Admin"
"""

import argparse
import getpass
import os
import sys

from dotenv import load_dotenv
from psycopg2.extras import RealDictCursor

from backend.auth import hash_password
from backend.db import get_conn


def main():
    load_dotenv()
    if not os.getenv("DATABASE_URL") or not os.getenv("JWT_SECRET"):
        print("Error: DATABASE_URL and JWT_SECRET must be set in .env.", file=sys.stderr)
        sys.exit(1)

    parser = argparse.ArgumentParser(description="Create or reset an Argon2id Clinic OS staff account.")
    parser.add_argument("--email", required=True, help="Account email address")
    parser.add_argument("--name", default="Clinic Administrator", help="Full name (for new accounts)")
    parser.add_argument(
        "--role",
        default="admin",
        choices=["admin", "receptionist"],
        help="Account role (default: admin). Use the Admin UI to add doctors.",
    )
    args = parser.parse_args()

    password = getpass.getpass(f"Enter new password for {args.email} (min 8 chars): ")
    if len(password) < 8:
        print("Error: password must be at least 8 characters.", file=sys.stderr)
        sys.exit(1)
    confirm = getpass.getpass("Confirm password: ")
    if password != confirm:
        print("Error: passwords do not match.", file=sys.stderr)
        sys.exit(1)

    email_clean = args.email.strip().lower()
    pw_hash = hash_password(password)

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT user_id, role FROM users WHERE LOWER(email) = %s", (email_clean,))
            existing = cur.fetchone()
            if existing:
                cur.execute(
                    """
                    UPDATE users
                    SET password_hash = %s, role = %s, is_active = TRUE
                    WHERE user_id = %s
                    RETURNING user_id, full_name, email, role
                    """,
                    (pw_hash, args.role, existing["user_id"]),
                )
                row = cur.fetchone()
                print(f"Updated account #{row['user_id']} ({row['email']}, role={row['role']}) with Argon2id hash.")
            else:
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role, is_active)
                    VALUES (%s, %s, %s, %s, TRUE)
                    RETURNING user_id, full_name, email, role
                    """,
                    (args.name.strip(), email_clean, pw_hash, args.role),
                )
                row = cur.fetchone()
                print(f"Created account #{row['user_id']} ({row['email']}, role={row['role']}) with Argon2id hash.")


if __name__ == "__main__":
    main()

"""Create a consistent offline snapshot. Never put credentials on the command line."""

import os
import sqlite3
import subprocess
from pathlib import Path
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection


class Command(BaseCommand):
    help = "Write a new private SQLite backup or pg_dump custom archive outside the source tree."

    def add_arguments(self, parser):
        parser.add_argument("destination", type=Path)

    def handle(self, destination, **options):
        path = destination.resolve()
        if path.is_relative_to(settings.BASE_DIR.resolve()):
            raise CommandError("Choose a location outside the repository.")
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except OSError as exc:
            raise CommandError(str(exc))
        try:
            with os.fdopen(fd, "wb") as output:
                if connection.vendor == "sqlite":
                    connection.ensure_connection()
                    backup = sqlite3.connect(path)
                    try:
                        connection.connection.backup(backup)
                        if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                            raise CommandError("Integrity check failed.")
                    finally:
                        backup.close()
                elif connection.vendor == "postgresql":
                    db = connection.settings_dict
                    env = dict(os.environ)
                    for name, key in {
                        "PGHOST": "HOST",
                        "PGPORT": "PORT",
                        "PGUSER": "USER",
                        "PGPASSWORD": "PASSWORD",
                        "PGDATABASE": "NAME",
                    }.items():
                        if db.get(key):
                            env[name] = str(db[key])
                    if db.get("OPTIONS", {}).get("sslmode"):
                        env["PGSSLMODE"] = db["OPTIONS"]["sslmode"]
                    subprocess.run(["pg_dump", "-Fc", "--no-password"], env=env, stdout=output, check=True)
                else:
                    raise CommandError("Unsupported database.")
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        self.stdout.write(f"Snapshot created at {path}")

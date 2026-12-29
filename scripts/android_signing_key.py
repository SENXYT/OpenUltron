#!/usr/bin/env python3
"""Derive the Android signing key from one long random passphrase.

The owner builds from a tablet, without a PC to run keytool on. So the only secret is a
passphrase in the GitHub secret ANDROID_SIGNING_SEED. The same passphrase gives the same key
and the same certificate, byte for byte, on every run: that is what Android compares before
it installs an update over the app.

The passphrase comes in through the environment and is never printed. The APK is public and
holds the public key, so a guessable passphrase could be found by trying: it must be long and
random (a password manager makes one), and scrypt makes each try expensive.

Usage: ANDROID_SIGNING_SEED=... android_signing_key.py KEY.pk8 CERT.pem
"""

from __future__ import annotations

import datetime
import hashlib
import os
import sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

# Changing any of these changes the key: installed apps could no longer be updated.
SALT = b"io.github.senxyt.meinultron/android-signing/v1"
P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
NAME = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Mein Ultron")])
BORN = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
ENDS = datetime.datetime(2076, 1, 1, tzinfo=datetime.timezone.utc)

MIN_LENGTH = 32


def derive(seed: str) -> tuple[ec.EllipticCurvePrivateKey, x509.Certificate]:
    """The key and its certificate for this passphrase."""
    seed = seed.strip()
    if len(seed) < MIN_LENGTH or len(set(seed)) < 10:
        raise ValueError(
            f"ANDROID_SIGNING_SEED must be random and at least {MIN_LENGTH} characters long"
        )
    raw = hashlib.scrypt(
        seed.encode(), salt=SALT, n=2**17, r=8, p=1, maxmem=2**28, dklen=48
    )
    key = ec.derive_private_key(
        int.from_bytes(raw, "big") % (P256_ORDER - 1) + 1, ec.SECP256R1()
    )
    cert = (
        x509.CertificateBuilder()
        .subject_name(NAME)
        .issuer_name(NAME)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(BORN)
        .not_valid_after(ENDS)
        # RFC 6979: without it the certificate would differ on every run.
        .sign(key, hashes.SHA256(), ecdsa_deterministic=True)
    )
    return key, cert


def main() -> int:
    key_path, cert_path = sys.argv[1:3]
    try:
        key, cert = derive(os.environ.get("ANDROID_SIGNING_SEED", ""))
    except ValueError as e:
        print(f"::error::{e}")
        return 1
    fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(
            key.private_bytes(
                serialization.Encoding.DER,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
    with open(cert_path, "wb") as f:
        f.write(cert.public_bytes(serialization.Encoding.PEM))
    print(f"Certificate SHA-256: {cert.fingerprint(hashes.SHA256()).hex()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

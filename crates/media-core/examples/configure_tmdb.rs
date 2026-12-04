//! Configure the OS vault using stdin; never put credentials in command arguments.
use ruvie_core::credentials::{CredentialVault, OsKeyringVault, SecretString};
use std::io::{self, BufRead};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut token = String::new();
    eprintln!("Waiting for TMDB credential on stdin (not echoed).");
    io::stdin().lock().read_line(&mut token)?;
    let secret = SecretString::new(token)?;
    let vault = OsKeyringVault::default();
    vault.set_secret("provider:tmdb", &secret)?;
    println!("TMDB credential saved to the OS credential vault.");
    Ok(())
}

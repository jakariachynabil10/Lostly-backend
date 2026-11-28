# Lostly backend

## Creating a staff account

From the backend directory, run:

```sh
npm run staff:create -- --role=ADMIN --email=admin@example.com --name="Lostly Admin"
```

Use `--role=MODERATOR` to create a moderator account. The script asks for a password
without echoing it in an interactive terminal. For non-interactive use, set
`STAFF_PASSWORD` in the command environment instead; the password is never printed.
Created staff accounts are marked as email-verified.

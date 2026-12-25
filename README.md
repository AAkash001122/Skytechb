# SkyTech – REST API (Backend)

🔗 **Live site:** https://skytechf-uwsw.vercel.app

⚙️ **Frontend code:** https://github.com/AAkash001122/Skytechf

API for the SkyTech agency website: it stores enquiries and powers the admin dashboard.

## Features

* JWT authentication with user and admin roles
* Password reset by email with hashed, expiring tokens
* Lead management: list, read, reply by email and delete
* Dashboard stats and notifications
* Rate limiting, Helmet, CORS and input validation

## Tech Stack

Node.js · Express 5 · MongoDB (Mongoose) · JWT · Nodemailer

## Run locally

1. Run `npm install`
2. Copy `.env.example` to `.env` and fill in the values
3. Run `npm run create-admin` to add an admin
4. Run `npm run dev`

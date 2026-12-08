# ADR-023: Devices belong to the installation

**Status:** Accepted. Amended for release 0.6 (ADR-030): the character a phone holds belongs to the campaign and survives a campaign switch; see "Amendment" below.

## Context

DOMAIN_MODEL §21 (version 1.1) tied every device to a campaign. A tablet or a TV is hardware that serves every campaign the GM runs, and campaigns do not exist as an entity until release 0.9. A per-campaign device would have to be set up again for each campaign, and release 0.2 would need an invented default campaign to hold the foreign key.

## Decision

A `Device` belongs to the **installation**. It has no `campaignId`. The GM assigns a class once and the assignment survives restarts and campaign changes.

What *is* campaign-specific, the character a phone holds, arrives in release 0.4 with the Character entity as `Device.characterId`, validated against the open campaign and released when the campaign changes.

## Consequences

- No placeholder campaign in the database; the devices migration has no foreign key to `campaigns`.
- API: `GET /api/v1/devices` and `/api/v1/join-qr/*` have no campaign segment, and the permission context carries no campaign.
- Switching campaign never forces the TV or the tablet to be set up again.
- A future hosted version, which would have several users per installation, must introduce an owner for devices; that is a later decision.

## Amendment (release 0.6, 2026-11-27)

The decision said the character a phone holds is "released when the campaign changes". With a campaign as a self-contained folder (ADR-030), that would make every phone pick its character again each time the GM switched to another campaign for one evening and back.

- **Holds belong to the campaign.** Each campaign remembers which device holds which of its characters, so switching away and back puts every phone back on the character it held. The same goes for a TV that shows one of the campaign's handouts.
- **Free is per campaign; Disconnect is per installation.** The GM frees a character in the open campaign only; a phone holding a character in another campaign keeps it there. Disconnect still makes the whole installation forget the device: its class is gone in every campaign.
- **Stale references are dropped lazily.** A disconnected device's hold in the open campaign is freed at once; holds and screen targets in other campaigns, or naming a device from another installation (a folder brought from another computer), are dropped when that campaign is next opened.
- What the decision above says about classes is unchanged: a class is assigned once, belongs to the installation, and survives restarts and campaign changes.

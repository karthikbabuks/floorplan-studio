---
id: topbar-advanced
title: The top bar, themes and Advanced
summary: Floors, zoom, theme, the shortcut buttons, and the Advanced tick that reveals the settings most plans never need.
category: start
tags: topbar, theme, advanced, floors, zoom, shortcuts, tablet
applies: topbar, dialog:view, field:project.activeTheme, field:ui.advanced, dialog:bench
see: start-here, canvas-tools, input-devices
order: 8
---

## What is where

The top bar is one row, grouped by what each control is for:

- **File** — Import…, Export…, and the Autosave tick.
- **View** — how the editor looks to *you*, none of which changes the house:
  Live states, Advanced, the editor theme, the keyboard shortcuts list, and
  Benchmark this device.
- **Notes, Sun, Light, Logic** — the dialogs that model the house beyond its
  rooms, one click away.
- **Dashboard…** — generating the Home Assistant dashboard.
- On the right: when the plan was last saved, **S** for the shortcut buttons,
  **?** for help, and **Save**.

On a narrower window the House buttons and Dashboard keep their icons and drop
their words (hover one for its name). Below about 900 pixels everything except
the floor, Save and help folds into **⋯**.

## Floors

Floors are tabs. Add one with **+**; each carries its own level height, its own
extent and its own icon. A floor's **level** is what stacks them in the house
overview, so it is worth setting even though nothing on the plan uses it.

## Theme

A theme decides the plan's colours. Two things it sets are different in kind:
the **floor background** must be a real colour, because a flooring generator
shades that colour to derive its own grain and grout and cannot shade a
variable. Everything else follows your Home Assistant theme.

## Advanced

Most panels hide their less-used settings behind the **Advanced** tick in the
**View** menu. With it
off, a panel carries what a plan actually needs; with it on, everything the type
declares.

In a long inspector, use **Jump to…** to go straight to a section such as
**Walls & railings** or **Home Assistant**. The list follows the selected
object and includes only visible sections. The **Advanced** button beside
it changes the same preference as **View → Advanced**.

## Zoom to fit

Worth pressing after adding a floor or importing a plan. It is also the fastest
way to find something you placed by accident a long way outside the house.

## Benchmark this device

**View → Benchmark this device** opens a page that times how fast the screen in
your hand draws a plan: building it, painting it, the night layer, switching a
lamp, and a short pan and zoom. Open it on the wall tablet or phone that will
show the dashboard, press **Start**, and it finishes in under a minute with a
suggested quality level (low, balanced or high) and the timings in a table.

It draws two invented houses, never your own project, and nothing is sent
anywhere. **Copy results** copies the device's facts and timings as text to
paste wherever you were asked for them. **← Editor** comes back here.

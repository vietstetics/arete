// The user's own machines (Nautilus, at their gym), per exercise on the Vitruve list: how each links the
// body to the stack (kind), the ratio as listed by retailers, and how to measure it. Listed ratios are
// cable to stack, never hands to stack; only a free cable makes them the same. Measured ratios and
// calibrations replace these. Mirrored in the Vitruve tracker website.
export const MACHINE_KINDS = {
  "cable": {
    "name": "Free cable",
    "link": "Your hand pulls the cable straight: hand speed along the cable = stack speed × the pulley ratio. The Vitruve on the stack confirms it through that number.",
    "measure": "Pull the handle 50 cm along the cable's line and measure how far the top plate rises. Ratio = 50 ÷ the rise."
  },
  "arms": {
    "name": "Arms on a pivot, cable to the stack",
    "link": "The handles sit on arms that pivot; a cable runs from the arms to the stack. The spec's 1:1 is cable to stack, not hands to stack: your hands move further than the stack, and if the arm's pulley is a cam the gap changes through the rep. A short calibration maps arm position to stack height; then the Vitruve on the stack confirms hand speed.",
    "measure": "With a light weight, push the handles to 4 positions (start, a third, two thirds, end). At each, measure how far the handles and the top plate have moved from the start. If handle ÷ plate is the same at all 4, it's a fixed ratio: save it. If it changes, it's a cam: the calibration sets handle it."
  },
  "rotary": {
    "name": "Rotary pad on a cam",
    "link": "A pad turns around a pivot at your joint (knee, hip, shoulder) and a cam winds the stack. Stack speed depends on the cam at each angle, so there's no single ratio. Arete reads your joint's speed in degrees a second; a calibration maps joint angle to stack height, and the Vitruve on the stack confirms it.",
    "measure": "No single number. The calibration does it: 2 slow sets with the camera seeing your limb and the stack together."
  },
  "lever": {
    "name": "Plate-loaded lever (no pulley)",
    "link": "Handles and plate horns are on one rigid arm, so hand speed ÷ horn speed is fixed: distance from the pivot to your hands ÷ distance from the pivot to the horn. The horn moves in an arc, so the Vitruve on it reads an estimate.",
    "measure": "Measure from the pivot to the middle of the handle, and from the pivot to the plate horn. Ratio = handle distance ÷ horn distance."
  },
  "bar": {
    "name": "Bar on rails (no pulley)",
    "link": "The bar is the load: bar speed = your speed, 1:1. No ratio. Counterbalancing changes the weight felt, not the speed.",
    "measure": "Nothing to measure."
  }
};
export const VBT_MACHINES = {
  "chest-press": [
    {
      "name": "Nautilus Impact Chest Press",
      "loaded": "Weight stack (pin)",
      "kind": "arms",
      "listed": "1:1 cable to stack (retailer spec)",
      "src": "https://upliftequipment.com/products/nautilus-impact-chest-press"
    },
    {
      "name": "Nautilus Leverage Converging Chest Press",
      "loaded": "Plates",
      "kind": "lever",
      "listed": "No pulley (plate-loaded)",
      "note": "Converging: the handles also move inward, so the camera reads the forward part of the press"
    }
  ],
  "pec-deck": [
    {
      "name": "Nautilus Impact Pec Fly / Rear Delt",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "Not listed",
      "note": "The rear-delt setting starts the arms in a different place: it gets its own calibration"
    }
  ],
  "lat-pulldown": [
    {
      "name": "Nautilus Impact Lat Pulldown",
      "loaded": "Weight stack (pin)",
      "kind": "cable",
      "listed": "1:1 (retailer spec)",
      "ratio": 1,
      "src": "https://fitnessexchange.com/products/nautilus-impact-lat-pulldown"
    }
  ],
  "sagittal-row": [
    {
      "name": "Nautilus Impact Vertical Row",
      "loaded": "Weight stack (pin)",
      "kind": "arms",
      "listed": "Not listed",
      "src": "https://thefitnessoutlet.com/products/nautilus-impact-vertical-row"
    },
    {
      "name": "Nautilus Multi-Station Cable Crossover (9NP-M9201)",
      "loaded": "Twin weight stacks",
      "kind": "cable",
      "listed": "2:1 on one retailer’s spec, “not applicable” on others: confirm with the tape",
      "ratio": 2,
      "src": "https://fitnesssupply.com/products/nautilus-multi-station-crossover-cable",
      "note": "Cable version of the row"
    }
  ],
  "tbar-row-machine": [
    {
      "name": "Nautilus Impact T-bar Row",
      "loaded": "Not confirmed: plates or pin?",
      "kind": "lever",
      "listed": "Model not found online",
      "note": "If it’s loaded with plates on horns it’s a lever (as written). If it has a pin stack, tell Claude"
    }
  ],
  "lateral-raise-machine": [
    {
      "name": "Nautilus Impact Lateral Raise (Deltoid Raise)",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "1:1 cable to stack (retailer spec)",
      "src": "https://fitnessexchange.com/products/nautilus-impact-deltoid-raise"
    }
  ],
  "shoulder-press-machine": [
    {
      "name": "Nautilus Impact Shoulder Press",
      "loaded": "Weight stack (pin)",
      "kind": "arms",
      "listed": "Not listed"
    }
  ],
  "smith-shrug": [
    {
      "name": "Nautilus Impact Smith Machine",
      "loaded": "Plates on the bar",
      "kind": "bar",
      "listed": "No pulley",
      "note": "Also used for the Smith variations (bench, RDL, hip thrust)"
    }
  ],
  "smith-hip-thrust": [
    {
      "name": "Nautilus Impact Smith Machine",
      "loaded": "Plates on the bar",
      "kind": "bar",
      "listed": "No pulley"
    }
  ],
  "upper-chest-fly": [
    {
      "name": "Nautilus Multi-Station Cable Crossover (9NP-M9201)",
      "loaded": "Twin weight stacks",
      "kind": "cable",
      "listed": "2:1 on one retailer’s spec, “not applicable” on others: confirm with the tape",
      "ratio": 2,
      "src": "https://fitnesssupply.com/products/nautilus-multi-station-crossover-cable",
      "note": "On a fly the hand moves in an arc, but the cable still measures the hand’s speed along the cable’s line: the camera needs the pulley’s position (one extra tap)"
    }
  ],
  "cable-curl": [
    {
      "name": "Nautilus Multi-Station Cable Crossover (9NP-M9201)",
      "loaded": "Twin weight stacks",
      "kind": "cable",
      "listed": "2:1 on one retailer’s spec, “not applicable” on others: confirm with the tape",
      "ratio": 2,
      "src": "https://fitnesssupply.com/products/nautilus-multi-station-crossover-cable"
    }
  ],
  "triceps-pushdown": [
    {
      "name": "Nautilus Multi-Station Cable Crossover (9NP-M9201)",
      "loaded": "Twin weight stacks",
      "kind": "cable",
      "listed": "2:1 on one retailer’s spec, “not applicable” on others: confirm with the tape",
      "ratio": 2,
      "src": "https://fitnesssupply.com/products/nautilus-multi-station-crossover-cable"
    }
  ],
  "cable-wrist-curl": [
    {
      "name": "Nautilus Multi-Station Cable Crossover (9NP-M9201)",
      "loaded": "Twin weight stacks",
      "kind": "cable",
      "listed": "2:1 on one retailer’s spec, “not applicable” on others: confirm with the tape",
      "ratio": 2,
      "src": "https://fitnesssupply.com/products/nautilus-multi-station-crossover-cable",
      "note": "Short range: at 2:1 the stack moves only half as far, so film the stack close"
    }
  ],
  "cable-crunch": [
    {
      "name": "Nautilus Multi-Station Cable Crossover (9NP-M9201)",
      "loaded": "Twin weight stacks",
      "kind": "cable",
      "listed": "2:1 on one retailer’s spec, “not applicable” on others: confirm with the tape",
      "ratio": 2,
      "src": "https://fitnesssupply.com/products/nautilus-multi-station-crossover-cable"
    }
  ],
  "leg-extension": [
    {
      "name": "Nautilus Impact Leg Extension",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "1:1 cable to stack (retailer spec)",
      "src": "https://fitnessexchange.com/products/nautilus-impact-leg-extension"
    }
  ],
  "seated-leg-curl": [
    {
      "name": "Nautilus Impact Leg Curl (seated)",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "1:1 cable to stack (retailer spec)",
      "src": "https://fitnessexchange.com/products/nautilus-impact-seated-leg-curl"
    },
    {
      "name": "Nautilus Impact Lying Leg Curl (prone)",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "1:1 cable to stack (retailer spec)",
      "src": "https://fitnessexchange.com/products/nautilus-impact-leg-curl",
      "note": "Its own machine and cam: its own calibration"
    }
  ],
  "hip-adduction": [
    {
      "name": "Nautilus Impact Hip Adductor",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "Not listed"
    },
    {
      "name": "Nautilus Impact Hip Abductor",
      "loaded": "Weight stack (pin)",
      "kind": "rotary",
      "listed": "Not listed",
      "note": "A separate machine from the adductor: its own calibration"
    }
  ],
  "standing-calf-machine": [
    {
      "name": "Nautilus Impact Calf Raise",
      "loaded": "Weight stack (pin)",
      "kind": "arms",
      "listed": "Not listed",
      "note": "Shoulder pads on an arm: the arm and the stack move different amounts"
    }
  ]
};
export const machinesFor = (exerciseId) => VBT_MACHINES[exerciseId] || [];

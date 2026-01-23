import { createStore, createEffect, sample } from 'effector';
import { model, trait, define, create } from '@effector/model'; // hypothetically

const showStatusFx = createEffect(async (lines: string) => {
  console.log(lines);
});

const personTrait = trait({
  $name: define.store('No Name'),
  employer: 'Unknown company',
});

const pilotTrait = trait({
  $status: define.store('Flies a plane!'),
  $totalFlights: define.store(0),
  fly: define.event<void>(),
}).use((props) => {
  sample({
    source: props.$totalFlights,
    clock: fly,
    fn: (totalFlies) => totalFlies + 1,
    target: props.$totalFlights,
  });
});

const BoeingPilot = model({
  context: {
    showStatusFx, // Default printer (can be redefined during model instantiation)
    $flyRate: define.store(200), // Pay for flight in this company
  },
  props: {
    person: {
      $name: define.store('Jonh'), // Generic default (instead of '' in trait)
      employer: 'Boeing',
    },
    pilot: {
      $status: define.store('Flies a Boeing!'), // Generic default (instead of '' in trait)
    },
  },
  trait: {
    pilot: pilotTrait,
    person: personTrait,
  },
  main: ({ context, props }) => {
    const $amountDue = createStore(0); // Total money the company owes pilot
    sample({
      source: props.person.$name,
      fn: (name) => `${name} flies a Boeing!`,
      target: props.pilot.$status,
    });
    sample({
      clock: props.pilot.$totalFlights,
      source: { payment: $amountDue, flyRate: context.flyRate },
      fn: ({ payment, flyRate }, newTotal) => {
        return payment + newTotal * flyRate;
      },
      target: $payment,
    });
    sample({
      clock: props.pilot.fly,
      source: props.pilot.$status,
      target: showStatusFx,
    });
    return {
      $amountDue,
      $flyRate: context.$flyRate,
    };
  },
});

//...

const pilotInstance = create(BoeingPilot, {
  context: {
    showStatusFx: showStatus, // Custom "printer"
  },
  props: {
    person: {
      $name: createStore('Sam'),
    },
  },
});

// Access

// pilotInstance.props.person.employer // "Boeing"
// pilotInstance.props.pilot.fly() -> Sam flies a Boeing!
// pilotInstance.props.pilot.fly() -> Sam flies a Boeing!
// pilotInstance.result.$amountDue // Store<400>

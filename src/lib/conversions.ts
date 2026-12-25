/**
 * Deen Leather - Measurement & Unit Conversion Engine
 *
 * Supports bidirectional conversions between metric (meters),
 * imperial (feet, yards, inches, compound feet + inches),
 * and area (square feet, square meters), plus discrete units (pcs, pkts, rolls, nozs).
 */

export type LinearUnit = 'meter' | 'foot' | 'yard' | 'feet_inches' | 'inch';
export type DiscreteUnit = 'pcs' | 'pkt' | 'roll' | 'noz' | 'dozen' | 'bundle' | 'set' | 'sheet' | 'can' | 'spool' | 'sq.ft';
export type AllUnits = LinearUnit | DiscreteUnit;

export interface ConversionSettings {
  meterToFeet: number;      // Default: 3.28084
  meterToYards: number;     // Default: 1.09361
  footToInches: number;     // Default: 12
  meterToInches: number;    // Default: 39.3701
  sqMeterToSqFeet: number;  // Default: 10.7639
  useStandardRounding: boolean;
  roundingDecimals: number; // Default: 2
}

export const DEFAULT_CONVERSION_SETTINGS: ConversionSettings = {
  meterToFeet: 3.28084,
  meterToYards: 1.09361,
  footToInches: 12,
  meterToInches: 39.3701,
  sqMeterToSqFeet: 10.7639,
  useStandardRounding: true,
  roundingDecimals: 2,
};

/**
 * Converts a quantity from any linear unit into meters.
 */
export function toMeters(
  qty: number,
  unit: LinearUnit,
  inches: number = 0,
  settings: ConversionSettings = DEFAULT_CONVERSION_SETTINGS
): number {
  if (qty <= 0 && inches <= 0) return 0;
  switch (unit) {
    case 'meter':
      return qty;
    case 'foot':
      return qty / settings.meterToFeet;
    case 'yard':
      return qty / settings.meterToYards;
    case 'inch':
      return qty / settings.meterToInches;
    case 'feet_inches': {
      const totalFeet = qty + (inches / settings.footToInches);
      return totalFeet / settings.meterToFeet;
    }
    default:
      return qty;
  }
}

/**
 * Converts meters into a target linear unit.
 */
export function fromMeters(
  meters: number,
  targetUnit: LinearUnit,
  settings: ConversionSettings = DEFAULT_CONVERSION_SETTINGS
): { qty: number; inches?: number; display: string } {
  if (meters <= 0) return { qty: 0, display: '0' };

  switch (targetUnit) {
    case 'meter':
      return {
        qty: round(meters, settings.roundingDecimals),
        display: `${round(meters, settings.roundingDecimals)} m`,
      };
    case 'foot': {
      const feet = meters * settings.meterToFeet;
      return {
        qty: round(feet, settings.roundingDecimals),
        display: `${round(feet, settings.roundingDecimals)} ft`,
      };
    }
    case 'yard': {
      const yards = meters * settings.meterToYards;
      return {
        qty: round(yards, settings.roundingDecimals),
        display: `${round(yards, settings.roundingDecimals)} yd`,
      };
    }
    case 'inch': {
      const inches = meters * settings.meterToInches;
      return {
        qty: round(inches, settings.roundingDecimals),
        display: `${round(inches, settings.roundingDecimals)} in`,
      };
    }
    case 'feet_inches': {
      const totalFeet = meters * settings.meterToFeet;
      const wholeFeet = Math.floor(totalFeet);
      const remainingInches = round((totalFeet - wholeFeet) * settings.footToInches, 1);
      if (remainingInches >= settings.footToInches) {
        return {
          qty: wholeFeet + 1,
          inches: 0,
          display: `${wholeFeet + 1} ft`,
        };
      }
      return {
        qty: wholeFeet,
        inches: remainingInches,
        display: remainingInches > 0 ? `${wholeFeet} ft ${remainingInches} in` : `${wholeFeet} ft`,
      };
    }
    default:
      return { qty: meters, display: `${meters}` };
  }
}

export function isPieceUnit(unit: string): boolean {
  return ['pcs', 'noz', 'unit', 'piece'].includes(unit);
}

export function isPackUnit(unit: string): boolean {
  return ['pkt', 'dozen', 'bundle', 'set'].includes(unit);
}

export function getAvailableUnitsFor(
  baseUnit: string,
  isLengthBased?: boolean
): { id: string; label: string; short: string }[] {
  if (isLengthBased) {
    return [
      { id: 'meter', label: 'Meters (m)', short: 'm' },
      { id: 'foot', label: 'Feet (ft)', short: 'ft' },
      { id: 'yard', label: 'Yards (yd)', short: 'yd' },
      { id: 'feet_inches', label: 'Feet + Inches', short: 'ft+in' },
    ];
  }
  if (isPackUnit(baseUnit) || isPieceUnit(baseUnit)) {
    return [
      { id: 'pkt', label: 'Packet (pkt)', short: 'pkt' },
      { id: 'pcs', label: 'Pieces (pcs)', short: 'pcs' },
      { id: 'noz', label: 'Numbers (nos)', short: 'nos' },
      { id: 'dozen', label: 'Dozen (dz)', short: 'dz' },
    ];
  }
  return [
    { id: baseUnit, label: unitLabel(baseUnit), short: unitShort(baseUnit) },
  ];
}

/**
 * Convert quantity from source unit to product's base unit.
 * Supports meters/feet/yards/inches, as well as discrete packet <-> piece conversions.
 */
export function convertToBaseUnit(
  inputQty: number,
  inputUnit: string,
  inputInches: number | undefined,
  baseUnit: string,
  settings: ConversionSettings = DEFAULT_CONVERSION_SETTINGS,
  packQuantity?: number
): { baseQty: number; displayQtyString: string } {
  // If base unit and input unit are the exact same discrete unit
  if (inputUnit === baseUnit && inputUnit !== 'feet_inches') {
    return {
      baseQty: inputQty,
      displayQtyString: `${inputQty} ${unitLabel(inputUnit)}`,
    };
  }

  // Discrete packet-to-piece conversions (e.g. helmet buckles, curtain hooks, rivets)
  const isInputPiece = isPieceUnit(inputUnit);
  const isInputPack = isPackUnit(inputUnit);
  const isBasePiece = isPieceUnit(baseUnit);
  const isBasePack = isPackUnit(baseUnit);

  const perPack = packQuantity && packQuantity > 0 ? packQuantity : (baseUnit === 'dozen' || inputUnit === 'dozen' ? 12 : 10);

  // Base is packet/dozen/bundle, customer buys in pieces or numbers
  if (isBasePack && isInputPiece) {
    const baseQty = round(inputQty / perPack, 4);
    return {
      baseQty,
      displayQtyString: `${inputQty} ${unitLabel(inputUnit)} (${baseQty} ${unitShort(baseUnit)})`,
    };
  }

  // Base is pieces/numbers, customer buys in packets/dozen
  if (isBasePiece && isInputPack) {
    const multiplier = inputUnit === 'dozen' ? 12 : perPack;
    const baseQty = round(inputQty * multiplier, 2);
    return {
      baseQty,
      displayQtyString: `${inputQty} ${unitLabel(inputUnit)} (${baseQty} ${unitShort(baseUnit)})`,
    };
  }

  // Base is a packet and customer buys by the dozen (or the other way round)
  if (isBasePack && isInputPack) {
    const inputPieces = inputUnit === 'dozen' ? 12 : perPack;
    const basePieces = baseUnit === 'dozen' ? 12 : perPack;
    const baseQty = round((inputQty * inputPieces) / basePieces, 4);
    return {
      baseQty,
      displayQtyString: `${inputQty} ${unitLabel(inputUnit)} (${baseQty} ${unitShort(baseUnit)})`,
    };
  }

  // Base is pieces/numbers and input is also pieces/numbers (1:1 equivalence)
  if (isBasePiece && isInputPiece) {
    return {
      baseQty: inputQty,
      displayQtyString: `${inputQty} ${unitLabel(inputUnit)}`,
    };
  }

  // Linear length conversions
  if (isLinearUnit(inputUnit) || isLinearUnit(baseUnit)) {
    // Rounding setting: clean 2-decimal cuts on receipts, or full precision when switched off.
    const decimals = settings.useStandardRounding ? settings.roundingDecimals : 4;

    // 1. Convert input to meters
    const meters = toMeters(inputQty, inputUnit as LinearUnit, inputInches ?? 0, settings);

    // 2. Format display string for what customer requested
    let displayStr = `${inputQty} ${unitLabel(inputUnit)}`;
    if (inputUnit === 'feet_inches') {
      displayStr = `${inputQty} ft${inputInches ? ` ${inputInches} in` : ''}`;
    }

    // 3. Convert meters to baseUnit of product
    if (baseUnit === 'meter') {
      return {
        baseQty: round(meters, decimals),
        displayQtyString: displayStr,
      };
    } else if (baseUnit === 'yard') {
      const yards = meters * settings.meterToYards;
      return {
        baseQty: round(yards, decimals),
        displayQtyString: displayStr,
      };
    } else if (baseUnit === 'foot') {
      const feet = meters * settings.meterToFeet;
      return {
        baseQty: round(feet, decimals),
        displayQtyString: displayStr,
      };
    }
  }

  // Default fallback for discrete or unmatched
  return {
    baseQty: inputQty,
    displayQtyString: `${inputQty} ${unitLabel(inputUnit)}`,
  };
}

export function isLinearUnit(unit: string): boolean {
  return ['meter', 'foot', 'yard', 'feet_inches', 'inch', 'm', 'ft', 'yd'].includes(unit);
}

export function unitLabel(unit: string): string {
  switch (unit) {
    case 'meter':
    case 'm':
      return 'meters';
    case 'foot':
    case 'ft':
      return 'feet';
    case 'yard':
    case 'yd':
      return 'yards';
    case 'feet_inches':
      return 'ft / in';
    case 'inch':
    case 'in':
      return 'inches';
    case 'sq.ft':
      return 'sq.ft';
    case 'pcs':
      return 'pcs';
    case 'pkt':
      return 'pkts';
    case 'roll':
      return 'rolls';
    case 'noz':
      return 'nozs';
    case 'dozen':
      return 'dozens';
    case 'set':
      return 'sets';
    case 'sheet':
      return 'sheets';
    case 'can':
      return 'cans';
    case 'spool':
      return 'spools';
    default:
      return unit;
  }
}

export function unitShort(unit: string): string {
  switch (unit) {
    case 'meter':
      return 'm';
    case 'foot':
      return 'ft';
    case 'yard':
      return 'yd';
    case 'feet_inches':
      return 'ft+in';
    case 'inch':
      return 'in';
    case 'sq.ft':
      return 'sq.ft';
    default:
      return unit;
  }
}

function round(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

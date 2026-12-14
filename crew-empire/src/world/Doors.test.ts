import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DoorIndex, hashStr, robRoom, roomName, shopRoom, type BuildingDoor } from './Doors';

const door = (id: string, x: number, z: number): BuildingDoor => ({ id, out: new THREE.Vector3(x, 0, z), heading: 0, type: 'cafe', name: id, style: 'city', town: 'solara' });

describe('Gebäudetüren', () => {
  it('leitet die Raumart eines Überfall-Ladens aus dem Namen ab', () => {
    expect(robRoom('Coral Juwelier')).toBe('jeweler');
    expect(robRoom('Pier Pfandhaus')).toBe('pawn');
    expect(robRoom('Cantina El Sol')).toBe('bar');
    expect(robRoom('Quickstop 24/7')).toBe('market');
    expect(robRoom('Irgendwas', true)).toBe('bank');
  });

  it('vergibt feste Namen und Ladenarten je Kennung', () => {
    const h = hashStr('f123_456');
    expect(hashStr('f123_456')).toBe(h);
    expect(roomName('home', 3)).toMatch(/^Familie /);
    expect(roomName('motel', 5)).toBe('Motelzimmer 6');
    expect(shopRoom(h)).toBe(shopRoom(h));
  });

  it('findet die nächste Tür im Umkreis', () => {
    const idx = new DoorIndex([door('a', 0, 0), door('b', 3, 0), door('c', 50, 50)]);
    expect(idx.near(0.4, 0.2)?.id).toBe('a');
    expect(idx.near(2.6, 0.1)?.id).toBe('b');
    expect(idx.near(20, 20)).toBeNull();
    expect(idx.near(49.5, 50.5)?.id).toBe('c');
    expect(idx.byId('c')?.out.x).toBe(50);
  });
});

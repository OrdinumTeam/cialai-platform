// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.tunnel

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StartGateTest {
  @Test
  fun stopsRightAwayWhenNothingIsPending() {
    val gate = StartGate()
    assertTrue(gate.requestStop())
  }

  @Test
  fun holdsTheStopUntilTheServiceIsInTheForeground() {
    val gate = StartGate()
    gate.begin()
    assertFalse(gate.requestStop())
    assertTrue(gate.started())
    assertTrue(gate.requestStop())
  }

  @Test
  fun aNewStartCancelsTheHeldStop() {
    val gate = StartGate()
    gate.begin()
    assertFalse(gate.requestStop())
    gate.begin()
    assertFalse(gate.started())
    assertFalse(gate.started())
  }

  @Test
  fun waitsForEveryPendingStartBeforeStopping() {
    val gate = StartGate()
    gate.begin()
    gate.begin()
    assertFalse(gate.requestStop())
    assertFalse(gate.started())
    assertTrue(gate.started())
  }

  @Test
  fun aRefusedStartRestoresTheHeldStop() {
    val gate = StartGate()
    gate.begin()
    assertFalse(gate.requestStop())
    val hadStop = gate.begin()
    assertTrue(hadStop)
    gate.abort(hadStop)
    assertTrue(gate.started())
  }

  @Test
  fun resetLeavesNothingPending() {
    val gate = StartGate()
    gate.begin()
    assertFalse(gate.requestStop())
    gate.reset()
    assertTrue(gate.requestStop())
    assertFalse(gate.started())
  }
}

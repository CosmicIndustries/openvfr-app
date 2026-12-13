/**
 * A drop-in for TouchableOpacity in a list under a search field, in a native bottom sheet.
 *
 * Why: in the sheet (Expo UI's bottom sheet), the first touch while the keyboard is open hides the keyboard, the sheet
 * resizes under the finger and React Native's touchable is cancelled before it fires: the first tap did nothing and the
 * second one worked (device log: list onTouchStart, keyboardDidHide, no press). The raw touch events still reach the
 * view the touch started on, so this one decides itself: a touch that ends near where it started, soon enough, is a press
 * (scrolling moves the finger, so it is not).
 */
import React, { useRef, useState } from 'react'
import { isTap } from '../utils/tapDetect'
import { View, type AccessibilityActionEvent, type GestureResponderEvent, type StyleProp, type ViewStyle, type Insets } from 'react-native'

export function TouchTap({ onPress, disabled, style, children, hitSlop, testID, accessibilityLabel, activeOpacity = 0.6 }: {
  onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; children?: React.ReactNode
  hitSlop?: Insets | number; testID?: string; accessibilityLabel?: string; activeOpacity?: number
}) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null)
  const [down, setDown] = useState(false)
  const point = (e: GestureResponderEvent) => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() })
  return (
    <View
      style={[style, (down || disabled) && { opacity: disabled ? 0.4 : activeOpacity }]}
      hitSlop={hitSlop}
      testID={testID}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e: AccessibilityActionEvent) => { if (e.nativeEvent.actionName === 'activate' && !disabled) onPress?.() }}
      onTouchStart={(e) => { if (disabled) return; start.current = point(e); setDown(true) }}
      onTouchEnd={(e) => {
        const s = start.current
        start.current = null
        setDown(false)
        if (s && !disabled && isTap(s, point(e))) onPress?.()
      }}
      onTouchCancel={() => {  start.current = null; setDown(false) }}
    >
      {children}
    </View>
  )
}

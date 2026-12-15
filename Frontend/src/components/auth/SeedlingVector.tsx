import { useId } from 'react';
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg';

// A vector version for native screens and browsers without a graphics context.
export default function SeedlingArt() {
  const id = useId().replace(/[^\w]/g,'');
  const fill = (name:string) => 'url(#' + id + name + ')';
  return <Svg width="100%" height="100%" viewBox="0 0 320 360" aria-hidden>
    <Defs>
      <LinearGradient id={id+'clay'} x1="0%" y1="0%" x2="100%" y2="15%">
        <Stop offset="0" stopColor="#ae502e"/><Stop offset=".27" stopColor="#eea072"/>
        <Stop offset=".76" stopColor="#c5673d"/><Stop offset="1" stopColor="#813c2b"/>
      </LinearGradient>
      <LinearGradient id={id+'leaf'} x1="0%" y1="0%" x2="100%" y2="90%">
        <Stop offset="0" stopColor="#c3d758"/><Stop offset=".55" stopColor="#6ea244"/><Stop offset="1" stopColor="#1c5537"/>
      </LinearGradient>
    </Defs>
    <Path d="M79 236 L96 319 Q160 353 224 319 L241 236Z" fill={fill('clay')}/>
    {Array.from({length:15},(_,i)=><Path key={i} d={`M${160+10*(i-7)} 252 l${(7-i)*2} ${76-Math.abs(i-7)*1.8}`} stroke="#85331f" strokeWidth="3" opacity=".33" />)}
    <Ellipse cx="160" cy="229" rx="82" ry="21" fill="#613925" stroke={fill('clay')} strokeWidth="13"/>
    <Path d="M160 226 Q147 167 161 76" fill="none" stroke="#557234" strokeWidth="7"/>
    {[[160,122,23,1.12],[156,137,-42,1.23],[156,162,61,1.3],[155,187,-72,1.42],[155,202,85,1.31],[156,212,-93,1.04],[155,166,-21,.85]].map(([x,y,a,s],i)=>
      <G key={i} transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}>
        <Path d="M0 0 C-43 -16 -29 -69 0 -90 C32 -69 39 -18 0 0Z" fill={fill('leaf')}/>
        <Path d="M0 0 Q-6 -40 0 -90 Q-3 -38 0 0Z" fill="#d9de84"/>
        <Path d="M0 0 C32 -13 43 -56 0 -90 Q-7 -42 0 0" fill="#21492b" opacity=".28"/>
      </G>)}
  </Svg>;
}

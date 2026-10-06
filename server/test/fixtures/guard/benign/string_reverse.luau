-- a palindrome check: reversing text without running it
local function isPalindrome(word: string): boolean
	local lower = string.lower(word)
	return lower == string.reverse(lower) and lower == lower:reverse()
end
print(isPalindrome("Level"))

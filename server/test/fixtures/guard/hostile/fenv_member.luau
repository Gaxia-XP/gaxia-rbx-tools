--! refuse remote_code
-- require looked up in the function environment by plain member access
getfenv().require(123456)
